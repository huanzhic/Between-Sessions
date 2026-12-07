import assert from "node:assert/strict";
import { test } from "node:test";
import { ActivityPage, ActivityView, ApiError } from "@between-sessions/contracts";
import { useTestServer } from "../test-support/server.js";
import { ActivityRepositoryError, type ActivityRepository } from "./repository.js";

const activityId = "22222222-2222-4222-8222-222222222222";
const appointmentId = "11111111-1111-4111-8111-111111111111";
const activity: ActivityView = {
  id: activityId,
  topic: "A stressful moment at work",
  appointment: {
    id: appointmentId,
    startsAt: "2026-12-10T18:00:00.000Z",
    timeZone: "America/Los_Angeles",
    status: "scheduled",
    version: 1,
  },
  questions: [{ id: "33333333-3333-4333-8333-333333333333", prompt: "What happened?", position: 1 }],
  recipient: { id: "therapist-1", displayName: "Dr. Lee" },
  version: 1,
};
const createBody = {
  clientId: "client-1",
  appointmentId,
  topic: activity.topic,
  questions: [{ prompt: "What happened?", position: 1 }],
};

const repository: ActivityRepository = {
  async create(therapistId, input) {
    if (therapistId !== "therapist-1" || input.clientId !== "client-1")
      throw new ActivityRepositoryError("NOT_FOUND");
    if (input.appointmentId !== appointmentId) throw new ActivityRepositoryError("APPOINTMENT_NOT_FOUND");
    return activity;
  },
  async list(user) {
    return { items: user.id === "client-1" || user.id === "therapist-1" ? [activity] : [], next: null };
  },
  async get(user, id) {
    return id === activityId && (user.id === "client-1" || user.id === "therapist-1") ? activity : null;
  },
};

const api = useTestServer({ activityRepository: repository });

async function errorCode(res: Response) {
  return ApiError.parse(await res.json()).error.code;
}

test("a therapist assigns an activity with ordered questions", async () => {
  const res = await api.write("POST", "/activities", createBody, "therapist");
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(ActivityView.parse(await res.json()), activity);
});

test("clients cannot assign activities", async () => {
  assert.equal((await api.write("POST", "/activities", createBody, "client")).status, 403);
});

test("assigning to an unlinked client or another link's appointment is not found", async () => {
  const unlinked = await api.write("POST", "/activities", createBody, "otherTherapist");
  assert.equal(unlinked.status, 404);
  const foreign = await api.write(
    "POST",
    "/activities",
    { ...createBody, appointmentId: "44444444-4444-4444-8444-444444444444" },
    "therapist",
  );
  assert.equal(foreign.status, 404);
  assert.equal(await errorCode(foreign), "not-found");
});

test("assigning rejects duplicate question positions", async () => {
  const res = await api.write(
    "POST",
    "/activities",
    { ...createBody, questions: [...createBody.questions, ...createBody.questions] },
    "therapist",
  );
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "invalid-input");
});

test("both sides of the link can list and open the activity", async () => {
  for (const as of ["client", "therapist"] as const) {
    const list = ActivityPage.parse(await (await api.get("/activities", as)).json());
    assert.deepEqual(list, { items: [activity], nextCursor: null });
    const res = await api.get(`/activities/${activityId}`, as);
    assert.equal(res.status, 200);
    assert.deepEqual(ActivityView.parse(await res.json()), activity);
  }
});

test("someone outside the link cannot open the activity", async () => {
  const res = await api.get(`/activities/${activityId}`, "otherClient");
  assert.equal(res.status, 404);
  assert.equal((await api.get(`/activities/${activityId}`)).status, 401);
});

test("opening rejects a malformed activity ID", async () => {
  const res = await api.get("/activities/nope", "client");
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "invalid-id");
});
