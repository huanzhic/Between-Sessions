import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, AppointmentPage, AppointmentView } from "@between-sessions/contracts";
import { useTestServer } from "../test-support/server.js";
import { AppointmentRepositoryError, type AppointmentRepository } from "./repository.js";

const appointmentId = "11111111-1111-4111-8111-111111111111";
const appointment: AppointmentView = {
  id: appointmentId,
  startsAt: "2026-12-10T18:00:00.000Z",
  timeZone: "America/Los_Angeles",
  status: "scheduled",
  version: 1,
};
const createBody = {
  clientId: "client-1",
  startsAt: appointment.startsAt,
  timeZone: appointment.timeZone,
};

const listCalls: { userId: string; cursor: unknown }[] = [];

const repository: AppointmentRepository = {
  async create(therapistId, input) {
    if (therapistId !== "therapist-1" || input.clientId !== "client-1")
      throw new AppointmentRepositoryError("NOT_FOUND");
    return appointment;
  },
  async list(user, cursor) {
    listCalls.push({ userId: user.id, cursor });
    return { items: [appointment], next: { at: new Date(appointment.startsAt), id: appointmentId } };
  },
  async update(therapistId, id, input) {
    if (therapistId !== "therapist-1" || id !== appointmentId)
      throw new AppointmentRepositoryError("NOT_FOUND");
    if (input.expectedVersion !== 1) throw new AppointmentRepositoryError("STALE_APPOINTMENT");
    const { expectedVersion: _, ...changes } = input;
    return { ...appointment, ...changes, version: 2 };
  },
};

const api = useTestServer({ appointmentRepository: repository });

async function errorCode(res: Response) {
  return ApiError.parse(await res.json()).error.code;
}

test("a therapist schedules an appointment with a linked client", async () => {
  const res = await api.write("POST", "/appointments", createBody, "therapist");
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(AppointmentView.parse(await res.json()), appointment);
});

test("scheduling needs a signed-in therapist", async () => {
  assert.equal((await api.write("POST", "/appointments", createBody)).status, 401);
  const res = await api.write("POST", "/appointments", createBody, "client");
  assert.equal(res.status, 403);
});

test("scheduling with an unlinked client looks like a missing resource", async () => {
  const res = await api.write("POST", "/appointments", createBody, "otherTherapist");
  assert.equal(res.status, 404);
  assert.equal(await errorCode(res), "not-found");
});

test("scheduling rejects a local time without a UTC instant", async () => {
  const res = await api.write(
    "POST",
    "/appointments",
    { ...createBody, startsAt: "2026-12-10T10:00:00-08:00" },
    "therapist",
  );
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "invalid-input");
});

test("scheduling rejects a write from another site", async () => {
  const res = await api.write("POST", "/appointments", createBody, "therapist", {
    Origin: "https://evil.example",
  });
  assert.equal(res.status, 403);
});

test("listing returns the signed-in user's page with an opaque cursor", async () => {
  const res = await api.get("/appointments", "client");
  assert.equal(res.status, 200);
  const page = AppointmentPage.parse(await res.json());
  assert.deepEqual(page.items, [appointment]);
  assert.ok(page.nextCursor);

  listCalls.length = 0;
  const next = await api.get(`/appointments?cursor=${page.nextCursor}`, "client");
  assert.equal(next.status, 200);
  assert.deepEqual(listCalls, [
    { userId: "client-1", cursor: { at: new Date(appointment.startsAt), id: appointmentId } },
  ]);
});

test("listing rejects a cursor it did not issue", async () => {
  const res = await api.get("/appointments?cursor=not-a-cursor", "client");
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "invalid-cursor");
});

test("a therapist reschedules with the version they saw", async () => {
  const res = await api.write(
    "PATCH",
    `/appointments/${appointmentId}`,
    { expectedVersion: 1, startsAt: "2026-12-11T18:00:00.000Z" },
    "therapist",
  );
  assert.equal(res.status, 200);
  const body = AppointmentView.parse(await res.json());
  assert.equal(body.version, 2);
  assert.equal(body.startsAt, "2026-12-11T18:00:00.000Z");
});

test("a stale reschedule is a conflict", async () => {
  const res = await api.write(
    "PATCH",
    `/appointments/${appointmentId}`,
    { expectedVersion: 5, status: "canceled" },
    "therapist",
  );
  assert.equal(res.status, 409);
  assert.equal(await errorCode(res), "stale-appointment");
});

test("an update must change something", async () => {
  const res = await api.write("PATCH", `/appointments/${appointmentId}`, { expectedVersion: 1 }, "therapist");
  assert.equal(res.status, 400);
});

test("clients and other therapists cannot change an appointment", async () => {
  const body = { expectedVersion: 1, status: "canceled" };
  assert.equal((await api.write("PATCH", `/appointments/${appointmentId}`, body, "client")).status, 403);
  const res = await api.write("PATCH", `/appointments/${appointmentId}`, body, "otherTherapist");
  assert.equal(res.status, 404);
});

test("updating rejects a malformed appointment ID", async () => {
  const res = await api.write("PATCH", "/appointments/nope", { expectedVersion: 1, status: "canceled" }, "therapist");
  assert.equal(res.status, 400);
  assert.equal(await errorCode(res), "invalid-id");
});
