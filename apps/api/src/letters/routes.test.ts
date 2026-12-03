import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ApiError,
  InboxPage,
  SendAvailability,
  SentLetterView,
  type SendLetterRequest,
} from "@between-sessions/contracts";
import { useTestServer } from "../test-support/server.js";
import { LetterRepositoryError, type LetterRepository } from "./repository.js";

const activityId = "22222222-2222-4222-8222-222222222222";
const letterId = "55555555-5555-4555-8555-555555555555";
const letter: SentLetterView = {
  id: letterId,
  activityId,
  appointmentId: "11111111-1111-4111-8111-111111111111",
  sender: { id: "client-1", displayName: "Maya Chen" },
  recipient: { id: "therapist-1", displayName: "Dr. Lee" },
  approvedBody: "Breaking it into smaller steps helped.",
  sentAt: "2026-12-09T20:00:00.000Z",
};
const availability: SendAvailability = {
  allowed: true,
  opensAt: "2026-12-09T18:00:00.000Z",
  closesAt: "2026-12-10T18:00:00.000Z",
  serverNow: "2026-12-09T20:00:00.000Z",
  policyVersion: "demo-24h-before-v1",
  appointmentVersion: 1,
};
const sendBody: SendLetterRequest = {
  recipientId: "therapist-1",
  approvedBody: letter.approvedBody,
  expectedDraftVersion: 2,
  expectedAppointmentVersion: 1,
  expectedPolicyVersion: "demo-24h-before-v1",
  confirmed: true,
};

// The approved body picks which failure the fake repository raises.
const failures: Record<string, LetterRepositoryError> = {
  "stale draft": new LetterRepositoryError("STALE_DRAFT"),
  "stale appointment": new LetterRepositoryError("STALE_APPOINTMENT"),
  "stale policy": new LetterRepositoryError("STALE_POLICY"),
  "new recipient": new LetterRepositoryError("RECIPIENT_CHANGED"),
  "reused key": new LetterRepositoryError("IDEMPOTENCY_CONFLICT"),
  "window closed": new LetterRepositoryError("SEND_BLOCKED", "closed"),
  "window not open": new LetterRepositoryError("SEND_BLOCKED", "not-open"),
  "appointment canceled": new LetterRepositoryError("SEND_BLOCKED", "canceled"),
  "already sent": new LetterRepositoryError("SEND_BLOCKED", "already-sent"),
};
const sentKeys = new Set<string>();

const repository: LetterRepository = {
  async availability(clientId, id) {
    return clientId === "client-1" && id === activityId ? availability : null;
  },
  async send(clientId, id, key, input) {
    if (clientId !== "client-1" || id !== activityId) throw new LetterRepositoryError("NOT_FOUND");
    const failure = failures[input.approvedBody];
    if (failure) throw failure;
    const replayed = sentKeys.has(key);
    sentKeys.add(key);
    return { letter, replayed };
  },
  async get(user, id) {
    return id === letterId && (user.id === "client-1" || user.id === "therapist-1") ? letter : null;
  },
  async inbox(therapistId) {
    return { items: therapistId === "therapist-1" ? [letter] : [], next: null };
  },
};

const api = useTestServer({ letterRepository: repository });

function send(body: unknown, key = "key-1", as: "client" | "therapist" | "otherClient" = "client") {
  return api.write("POST", `/activities/${activityId}/letters`, body, as, { "Idempotency-Key": key });
}

async function errorCode(res: Response) {
  return ApiError.parse(await res.json()).error.code;
}

test("a client checks whether sending is open", async () => {
  const res = await api.get(`/activities/${activityId}/send-availability`, "client");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(SendAvailability.parse(await res.json()), availability);
});

test("send availability is client-only and owner-only", async () => {
  assert.equal((await api.get(`/activities/${activityId}/send-availability`, "therapist")).status, 403);
  assert.equal((await api.get(`/activities/${activityId}/send-availability`, "otherClient")).status, 404);
});

test("a client sends an approved letter once, and a retry returns the same letter", async () => {
  const first = await send(sendBody, "retry-key");
  assert.equal(first.status, 201);
  assert.deepEqual(SentLetterView.parse(await first.json()), letter);

  const retry = await send(sendBody, "retry-key");
  assert.equal(retry.status, 200);
  assert.deepEqual(SentLetterView.parse(await retry.json()), letter);
});

test("sending needs an idempotency key", async () => {
  const res = await api.write("POST", `/activities/${activityId}/letters`, sendBody, "client");
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "missing-idempotency-key");
});

test("sending needs explicit confirmation", async () => {
  const res = await send({ ...sendBody, confirmed: false });
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "invalid-input");
});

test("therapists cannot send, and nobody can send for another client", async () => {
  assert.equal((await send(sendBody, "k", "therapist")).status, 403);
  assert.equal((await send(sendBody, "k", "otherClient")).status, 404);
});

test("a changed draft, appointment, policy or recipient is a conflict", async () => {
  for (const [body, code] of [
    ["stale draft", "stale-draft"],
    ["stale appointment", "stale-appointment"],
    ["stale policy", "stale-policy"],
    ["new recipient", "recipient-changed"],
    ["reused key", "idempotency-conflict"],
  ]) {
    const res = await send({ ...sendBody, approvedBody: body });
    assert.equal(res.status, 409, body);
    assert.equal(await errorCode(res), code);
  }
});

test("a send outside the window is refused with the reason", async () => {
  for (const [body, code] of [
    ["window closed", "window-closed"],
    ["window not open", "window-not-open"],
    ["appointment canceled", "appointment-canceled"],
    ["already sent", "already-sent"],
  ]) {
    const res = await send({ ...sendBody, approvedBody: body });
    assert.equal(res.status, 422, body);
    assert.equal(await errorCode(res), code);
  }
});

test("error responses never echo the letter", async () => {
  const res = await send({ ...sendBody, approvedBody: "stale draft" });
  assert.doesNotMatch(await res.text(), /stale draft/);
});

test("the sender and the recipient can open a sent letter", async () => {
  for (const as of ["client", "therapist"] as const) {
    const res = await api.get(`/letters/${letterId}`, as);
    assert.equal(res.status, 200);
    assert.deepEqual(SentLetterView.parse(await res.json()), letter);
  }
  assert.equal((await api.get(`/letters/${letterId}`, "otherTherapist")).status, 404);
  assert.equal((await api.get("/letters/nope", "client")).status, 400);
});

test("the inbox lists letters sent to the signed-in therapist", async () => {
  const res = await api.get("/inbox", "therapist");
  assert.equal(res.status, 200);
  assert.deepEqual(InboxPage.parse(await res.json()), { items: [letter], nextCursor: null });
  assert.equal((await api.get("/inbox", "client")).status, 403);
  assert.equal((await api.get("/inbox?cursor=bogus", "therapist")).status, 400);
});
