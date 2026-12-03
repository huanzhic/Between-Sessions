import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, SummarySuggestion } from "@between-sessions/contracts";
import { useTestServer } from "../test-support/server.js";
import { SummaryProviderError, type SummaryProvider, type SummarySourceItem } from "./provider.js";
import { SummaryRepositoryError, type SummaryRepository } from "./repository.js";

const activityId = "22222222-2222-4222-8222-222222222222";
const happened = "33333333-3333-4333-8333-333333333333";
const helped = "44444444-4444-4444-8444-444444444444";
const blank = "66666666-6666-4666-8666-666666666666";
const privateAnswer = "The meeting was stressful. Later my coworker helped.";

const answers: Record<string, SummarySourceItem> = {
  [happened]: { questionId: happened, prompt: "What happened?", answer: privateAnswer },
  [helped]: { questionId: helped, prompt: "What helped?", answer: "Breaking it into steps." },
  [blank]: { questionId: blank, prompt: "Anything else?", answer: "  " },
};

const repository: SummaryRepository = {
  async loadSource(clientId, id, expectedDraftVersion, selected) {
    if (clientId !== "client-1" || id !== activityId) throw new SummaryRepositoryError("NOT_FOUND");
    if (expectedDraftVersion !== 4) throw new SummaryRepositoryError("STALE_DRAFT");
    if (selected.some((q) => !answers[q])) throw new SummaryRepositoryError("INVALID_QUESTION");
    return { draftVersion: 4, items: selected.map((q) => answers[q]!) };
  },
};

// The next model output, or a provider failure to raise.
let modelResult: unknown;
const providerCalls: SummarySourceItem[][] = [];
const provider: SummaryProvider = {
  async summarize(items) {
    providerCalls.push(items);
    if (modelResult instanceof SummaryProviderError) throw modelResult;
    return modelResult;
  },
};

const goodOutput = {
  sections: [
    {
      kind: "what_happened",
      items: [{ text: "A meeting was stressful; a coworker helped later.", sourceQuestionIds: [happened] }],
    },
  ],
};

const api = useTestServer({ summaryRepository: repository, summaryProvider: provider });
const unconfigured = useTestServer({ summaryRepository: repository });

function request(body: unknown, as: "client" | "therapist" | "otherClient" = "client", server = api) {
  return server.write("POST", `/activities/${activityId}/ai-summary`, body, as);
}

async function errorCode(res: Response) {
  return ApiError.parse(await res.json()).error.code;
}

test("a client gets a private suggestion built from the answers they selected", async () => {
  modelResult = goodOutput;
  providerCalls.length = 0;
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [happened, blank] });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = SummarySuggestion.parse(await res.json());
  // The version comes from the server's draft, never from the model.
  assert.equal(body.sourceDraftVersion, 4);
  assert.deepEqual(body.sections, goodOutput.sections);
  // Blank answers are not sent to the model.
  assert.deepEqual(providerCalls, [[answers[happened]]]);
});

test("therapists cannot request summaries", async () => {
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [happened] }, "therapist");
  assert.equal(res.status, 403);
});

test("another client's activity is not found", async () => {
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [happened] }, "otherClient");
  assert.equal(res.status, 404);
});

test("a stale draft version is a conflict", async () => {
  const res = await request({ expectedDraftVersion: 3, selectedQuestionIds: [happened] });
  assert.equal(res.status, 409);
  assert.equal(await errorCode(res), "stale-draft");
});

test("selecting a question outside the activity is rejected", async () => {
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: ["77777777-7777-4777-8777-777777777777"] });
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "invalid-question");
});

test("only blank answers suggest manual writing instead of a model call", async () => {
  providerCalls.length = 0;
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [blank] });
  assert.equal(res.status, 422);
  assert.equal(await errorCode(res), "nothing-to-summarize");
  assert.equal(providerCalls.length, 0);
});

test("output citing an unselected question is rejected", async () => {
  modelResult = {
    sections: [{ kind: "what_happened", items: [{ text: "x", sourceQuestionIds: [helped] }] }],
  };
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [happened] });
  assert.equal(res.status, 502);
  assert.equal(await errorCode(res), "invalid-output");
});

test("malformed output is rejected without echoing it", async () => {
  modelResult = { sections: [{ kind: "diagnosis", items: [{ text: privateAnswer, sourceQuestionIds: [happened] }] }] };
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [happened] });
  assert.equal(res.status, 502);
  assert.doesNotMatch(await res.text(), /stressful/);
});

test("provider failures map to retryable statuses", async () => {
  for (const [code, status] of [
    ["rate-limited", 429],
    ["unavailable", 503],
    ["timeout", 504],
    ["invalid-output", 502],
  ] as const) {
    modelResult = new SummaryProviderError(code);
    const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [happened] });
    assert.equal(res.status, status, code);
    assert.equal(await errorCode(res), code === "unavailable" ? "ai-unavailable" : code);
  }
});

test("without a configured provider the feature reports unavailable", async () => {
  const res = await request({ expectedDraftVersion: 4, selectedQuestionIds: [happened] }, "client", unconfigured);
  assert.equal(res.status, 503);
  assert.equal(await errorCode(res), "ai-unavailable");
});
