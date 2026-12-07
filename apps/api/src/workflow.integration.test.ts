import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, describe, test } from "node:test";
import { SentLetterView, limits, type SendLetterRequest } from "@between-sessions/contracts";
import { ActivityRepositoryError, createActivityRepository } from "./activities/repository.js";
import { AppointmentRepositoryError, createAppointmentRepository } from "./appointments/repository.js";
import type { SessionUser } from "./auth/session.js";
import { createClientRepository } from "./clients/repository.js";
import { createDraftRepository } from "./drafts/repository.js";
import { LetterRepositoryError, createLetterRepository } from "./letters/repository.js";
import { demoWindowPolicy } from "./policy/send-policy.js";
import { SummaryRepositoryError, createSummaryRepository } from "./summaries/repository.js";
import type { Prisma, PrismaClient } from "./generated/prisma/client.js";

const HOUR = 60 * 60 * 1000;

function person(role: SessionUser["role"], displayName: string): SessionUser {
  return { id: randomUUID(), role, displayName };
}

// Fictional people; nothing here is real patient data.
const lee = person("therapist", "Dr. Lee");
const patel = person("therapist", "Dr. Patel");
const maya = person("client", "Maya Chen");
const sam = person("client", "Sam Ortiz");
const userIds = [lee, patel, maya, sam].map((u) => u.id);

async function expectCode(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => assert.fail(`expected ${code}`),
    (e: unknown) => e as { code?: string; reason?: string },
  );
  assert.equal(error.code, code, String(error));
  if (reason) assert.equal(error.reason, reason);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

// Run the actual repository transaction, pausing just before its commit so another
// connection can attempt a conflicting operation while its locks are still held.
function pauseBeforeCommit(prisma: PrismaClient) {
  const reached = deferred<number>();
  const resume = deferred<void>();
  const client = {
    $transaction: (
      work: (tx: Prisma.TransactionClient) => Promise<unknown>,
      options: { maxWait?: number; timeout?: number },
    ) => prisma.$transaction(async (tx) => {
      const result = await work(tx);
      const [backend] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      reached.resolve(backend!.pid);
      await resume.promise;
      return result;
    }, options),
  } as unknown as PrismaClient;
  return { client, reached: reached.promise, release: () => resume.resolve() };
}

async function waitForBlockedTransaction(prisma: PrismaClient, blockerPid: number) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const [result] = await prisma.$queryRaw<{ blocked: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database()
          AND ${blockerPid}::int = ANY(pg_blocking_pids(pid))
      ) AS blocked
    `;
    if (result?.blocked) return;
    await delay(25);
  }
  assert.fail("Expected the competing save/send to wait for the first transaction");
}

describe("workflow repositories against PostgreSQL", { skip: process.env.RUN_DB_TESTS !== "1" }, () => {
  let prisma: PrismaClient;
  let clock = new Date();
  let repos: {
    appointments: ReturnType<typeof createAppointmentRepository>;
    activities: ReturnType<typeof createActivityRepository>;
    clients: ReturnType<typeof createClientRepository>;
    drafts: ReturnType<typeof createDraftRepository>;
    letters: ReturnType<typeof createLetterRepository>;
    summaries: ReturnType<typeof createSummaryRepository>;
  };

  before(async () => {
    ({ prisma } = await import("./lib/prisma.js"));
    repos = {
      appointments: createAppointmentRepository(prisma),
      activities: createActivityRepository(prisma),
      clients: createClientRepository(prisma),
      drafts: createDraftRepository(prisma),
      letters: createLetterRepository(prisma, { policy: demoWindowPolicy, now: () => clock }),
      summaries: createSummaryRepository(prisma),
    };
    await prisma.user.createMany({
      data: [lee, patel, maya, sam].map((u) => ({
        id: u.id,
        name: u.displayName,
        email: `${u.id}@example.test`,
        role: u.role,
      })),
    });
    await prisma.therapistClient.createMany({
      data: [
        { therapistId: lee.id, clientId: maya.id },
        { therapistId: patel.id, clientId: sam.id },
      ],
    });
  });

  after(async () => {
    const mine = { in: userIds };
    await prisma.sendIdempotency.deleteMany({ where: { actorId: mine } });
    // The sent_letters trigger blocks every delete; suspending triggers for this one
    // transaction needs a superuser, which the disposable test database provides.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
      await tx.sentLetter.deleteMany({ where: { clientId: mine } });
    });
    await prisma.reflectionDraft.deleteMany({ where: { clientId: mine } });
    const links = { therapistClient: { therapistId: mine } };
    await prisma.activity.deleteMany({ where: links });
    await prisma.appointment.deleteMany({ where: links });
    await prisma.therapistClient.deleteMany({ where: { therapistId: mine } });
    await prisma.user.deleteMany({ where: { id: mine } });
    await prisma.$disconnect();
  });

  async function schedule(startsAt: Date, therapist = lee, client = maya) {
    return repos.appointments.create(therapist.id, {
      clientId: client.id,
      startsAt: startsAt.toISOString(),
      timeZone: "America/Los_Angeles",
    });
  }

  async function assign(appointmentId: string, therapist = lee, client = maya) {
    return repos.activities.create(therapist.id, {
      clientId: client.id,
      appointmentId,
      topic: "A stressful moment at work",
      questions: [
        { prompt: "What helped?", position: 2 },
        { prompt: "What happened?", position: 1 },
      ],
    });
  }

  test("only linked therapists schedule, and each side sees only its own link", async () => {
    const appointment = await schedule(new Date(Date.now() + 48 * HOUR));
    assert.equal(appointment.version, 1);
    await expectCode(schedule(new Date(), patel, maya), "NOT_FOUND");

    const ids = async (user: SessionUser) =>
      (await repos.appointments.list(user, null)).items.map((a) => a.id);
    assert.ok((await ids(maya)).includes(appointment.id));
    assert.ok((await ids(lee)).includes(appointment.id));
    assert.ok(!(await ids(sam)).includes(appointment.id));
    assert.ok(!(await ids(patel)).includes(appointment.id));
  });

  test("rescheduling needs the current version and the owning therapist", async () => {
    const appointment = await schedule(new Date(Date.now() + 72 * HOUR));
    const moved = await repos.appointments.update(lee.id, appointment.id, {
      expectedVersion: 1,
      startsAt: "2027-01-05T17:00:00.000Z",
    });
    assert.equal(moved.version, 2);
    assert.equal(moved.startsAt, "2027-01-05T17:00:00.000Z");
    await expectCode(
      repos.appointments.update(lee.id, appointment.id, { expectedVersion: 1, status: "canceled" }),
      "STALE_APPOINTMENT",
    );
    await expectCode(
      repos.appointments.update(patel.id, appointment.id, { expectedVersion: 2, status: "canceled" }),
      "NOT_FOUND",
    );
  });

  test("appointment pages cover every row exactly once", async () => {
    const link = await prisma.therapistClient.findFirstOrThrow({
      where: { therapistId: patel.id, clientId: sam.id },
    });
    const base = Date.UTC(2027, 0, 1);
    await prisma.appointment.createMany({
      data: Array.from({ length: limits.pageSize + 1 }, (_, i) => ({
        therapistClientId: link.id,
        // Pairs share a start time so the ID tiebreak is exercised.
        startsAt: new Date(base + Math.floor(i / 2) * HOUR),
        timeZone: "UTC",
      })),
    });
    const first = await repos.appointments.list(sam, null);
    assert.equal(first.items.length, limits.pageSize);
    assert.ok(first.next);
    const second = await repos.appointments.list(sam, first.next);
    assert.equal(second.next, null);
    const all = [...first.items, ...second.items].map((a) => a.id);
    assert.equal(new Set(all).size, limits.pageSize + 1);
  });

  test("activities attach only to the same link's appointment and stay inside the link", async () => {
    const appointment = await schedule(new Date(Date.now() + 48 * HOUR));
    const activity = await assign(appointment.id);
    assert.deepEqual(
      activity.questions.map((q) => q.prompt),
      ["What happened?", "What helped?"],
    );
    assert.deepEqual(activity.recipient, { id: lee.id, displayName: "Dr. Lee" });

    const samsAppointment = await schedule(new Date(Date.now() + 48 * HOUR), patel, sam);
    await expectCode(assign(samsAppointment.id), "APPOINTMENT_NOT_FOUND");
    await expectCode(assign(appointment.id, patel, maya), "NOT_FOUND");

    assert.equal((await repos.activities.get(maya, activity.id))?.id, activity.id);
    assert.equal((await repos.activities.get(lee, activity.id))?.id, activity.id);
    assert.equal(await repos.activities.get(sam, activity.id), null);
    assert.equal(await repos.activities.get(patel, activity.id), null);
    assert.ok((await repos.activities.list(maya, null)).items.some((a) => a.id === activity.id));
    assert.ok(!(await repos.activities.list(sam, null)).items.some((a) => a.id === activity.id));
  });

  test("a therapist's client list holds only their own linked clients", async () => {
    assert.deepEqual(await repos.clients.list(lee.id), [{ id: maya.id, displayName: "Maya Chen" }]);
    assert.deepEqual(await repos.clients.list(patel.id), [{ id: sam.id, displayName: "Sam Ortiz" }]);
  });

  test("summaries load only the selected answers of the current draft", async () => {
    const appointment = await schedule(new Date(Date.now() + 48 * HOUR));
    const activity = await assign(appointment.id);
    const [happened, helped] = activity.questions;
    await repos.drafts.saveDraft(activity.id, maya.id, {
      expectedVersion: 0,
      answers: [
        { questionId: happened!.id, text: "The meeting was stressful." },
        { questionId: helped!.id, text: "My coworker helped." },
      ],
      privateWriting: "Never shared with the model.",
      summary: { text: "", origin: "manual" },
    });

    const source = await repos.summaries.loadSource(maya.id, activity.id, 1, [helped!.id]);
    assert.deepEqual(source, {
      draftVersion: 1,
      items: [{ questionId: helped!.id, prompt: "What helped?", answer: "My coworker helped." }],
    });
    await expectCode(repos.summaries.loadSource(maya.id, activity.id, 0, [helped!.id]), "STALE_DRAFT");
    await expectCode(
      repos.summaries.loadSource(maya.id, activity.id, 1, [randomUUID()]),
      "INVALID_QUESTION",
    );
    await expectCode(repos.summaries.loadSource(sam.id, activity.id, 1, [helped!.id]), "NOT_FOUND");
  });

  for (const initialVersion of [0, 1]) {
    for (const firstOperation of ["save", "send"] as const) {
      test(`${firstOperation} serializes with the competing operation at draft version ${initialVersion}`, async () => {
        const appointment = await schedule(new Date(clock.getTime() + 2 * HOUR));
        const activity = await assign(appointment.id);
        const draftInput = {
          expectedVersion: 0,
          answers: [],
          privateWriting: "Private notes.",
          summary: { text: "Originally reviewed letter.", origin: "manual" as const },
        };
        if (initialVersion === 1) {
          await repos.drafts.saveDraft(activity.id, maya.id, draftInput);
        }
        const save = (db: PrismaClient) => createDraftRepository(db).saveDraft(activity.id, maya.id, {
          ...draftInput,
          expectedVersion: initialVersion,
          summary: { text: "Newer letter saved in another tab.", origin: "manual" },
        });
        const send = (db: PrismaClient) => createLetterRepository(db, {
          policy: demoWindowPolicy, now: () => clock,
        }).send(maya.id, activity.id, randomUUID(), {
          recipientId: lee.id,
          approvedBody: draftInput.summary.text,
          expectedDraftVersion: initialVersion,
          expectedAppointmentVersion: 1,
          expectedPolicyVersion: demoWindowPolicy.version,
          confirmed: true,
        });

        const paused = pauseBeforeCommit(prisma);
        const first: Promise<unknown> = firstOperation === "save" ? save(paused.client) : send(paused.client);
        const firstResult = Promise.allSettled([first]);
        let secondResult: ReturnType<typeof Promise.allSettled> | undefined;
        try {
          const blockerPid = await Promise.race([
            paused.reached,
            firstResult.then(() => assert.fail("First operation finished without pausing")),
          ]);
          secondResult = Promise.allSettled([firstOperation === "save" ? send(prisma) : save(prisma)]);
          await waitForBlockedTransaction(prisma, blockerPid);
          paused.release();

          assert.equal((await firstResult)[0]!.status, "fulfilled");
          const [second] = await secondResult;
          assert.ok(second);
          const current = await repos.drafts.getDraft(activity.id, maya.id);
          assert.equal(current?.version, initialVersion + 1);
          assert.equal(current?.summary.text, "Newer letter saved in another tab.");
          const letters = await prisma.sentLetter.findMany({ where: { activityId: activity.id } });
          if (firstOperation === "save") {
            assert.equal(second.status, "rejected");
            if (second.status === "rejected") {
              assert.ok(second.reason instanceof LetterRepositoryError);
              assert.equal(second.reason.code, "STALE_DRAFT");
            }
            assert.equal(letters.length, 0);
            assert.equal(await prisma.sendIdempotency.count({ where: { activityId: activity.id } }), 0);
          } else {
            assert.equal(second.status, "fulfilled");
            assert.equal(letters.length, 1);
            assert.equal(letters[0]!.sourceVersion, initialVersion);
            assert.equal(letters[0]!.approvedBody, draftInput.summary.text);
          }
        } finally {
          paused.release();
          await firstResult;
          await secondResult;
        }
      });
    }
  }

  describe("sending a letter", () => {
    let activityId: string;
    let request: SendLetterRequest;

    before(async () => {
      const startsAt = new Date(Date.now() + 48 * HOUR);
      clock = new Date(startsAt.getTime() - 2 * HOUR); // inside the 24h window
      const appointment = await schedule(startsAt);
      activityId = (await assign(appointment.id)).id;
      await repos.drafts.saveDraft(activityId, maya.id, {
        expectedVersion: 0,
        answers: [],
        privateWriting: "Private notes.",
        summary: { text: "Breaking it into smaller steps helped.", origin: "manual" },
      });
      request = {
        recipientId: lee.id,
        approvedBody: "Breaking it into smaller steps helped.",
        expectedDraftVersion: 1,
        expectedAppointmentVersion: 1,
        expectedPolicyVersion: demoWindowPolicy.version,
        confirmed: true,
      };
    });

    test("availability reports the open window to the client only", async () => {
      const availability = await repos.letters.availability(maya.id, activityId);
      assert.equal(availability?.allowed, true);
      assert.equal(availability?.serverNow, clock.toISOString());
      assert.equal(await repos.letters.availability(sam.id, activityId), null);
    });

    test("stale versions and a wrong recipient are refused before anything is written", async () => {
      const send = (changes: Partial<SendLetterRequest>) =>
        repos.letters.send(maya.id, activityId, randomUUID(), { ...request, ...changes });
      await expectCode(send({ expectedDraftVersion: 0 }), "STALE_DRAFT");
      await expectCode(send({ expectedAppointmentVersion: 2 }), "STALE_APPOINTMENT");
      await expectCode(send({ expectedPolicyVersion: "old-policy" }), "STALE_POLICY");
      await expectCode(send({ recipientId: patel.id }), "RECIPIENT_CHANGED");
      await expectCode(repos.letters.send(sam.id, activityId, randomUUID(), request), "NOT_FOUND");
      assert.equal(await prisma.sentLetter.count({ where: { activityId } }), 0);
    });

    test("concurrent sends produce exactly one letter, and retries replay it", async () => {
      const results = await Promise.allSettled([
        repos.letters.send(maya.id, activityId, "key-a", request),
        repos.letters.send(maya.id, activityId, "key-b", request),
      ]);
      const sent = results.filter((r) => r.status === "fulfilled");
      assert.equal(sent.length, 1);
      const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      assert.ok(refused.reason instanceof LetterRepositoryError);
      assert.equal(refused.reason.reason, "already-sent");

      const { letter } = sent[0]!.value;
      const key = results[0]!.status === "fulfilled" ? "key-a" : "key-b";
      const retry = await repos.letters.send(maya.id, activityId, key, request);
      assert.deepEqual(retry, { letter, replayed: true });
      await expectCode(
        repos.letters.send(maya.id, activityId, key, { ...request, approvedBody: "Different." }),
        "IDEMPOTENCY_CONFLICT",
      );
      assert.equal(await prisma.sentLetter.count({ where: { activityId } }), 1);
    });

    test("the sent letter is a fixed snapshot visible only to its two parties", async () => {
      const [letter] = (await repos.letters.inbox(lee.id, null)).items.filter(
        (l) => l.activityId === activityId,
      );
      assert.ok(letter);
      SentLetterView.parse(letter); // strict: no private fields
      assert.equal(letter.sentAt, clock.toISOString());

      await repos.drafts.saveDraft(activityId, maya.id, {
        expectedVersion: 1,
        answers: [],
        privateWriting: "Edited after sending.",
        summary: { text: "A different letter.", origin: "manual" },
      });
      await assert.rejects(
        prisma.sentLetter.update({ where: { id: letter.id }, data: { approvedBody: "Tampered." } }),
        /cannot be modified/,
      );
      assert.deepEqual(await repos.letters.get(maya, letter.id), letter);
      assert.deepEqual(await repos.letters.get(lee, letter.id), letter);
      assert.equal(await repos.letters.get(sam, letter.id), null);
      assert.equal(await repos.letters.get(patel, letter.id), null);
      assert.deepEqual((await repos.letters.inbox(patel.id, null)).items, []);
    });

    test("sending after the appointment starts is refused as closed", async () => {
      const startsAt = new Date(Date.now() + 48 * HOUR);
      const appointment = await schedule(startsAt);
      const activity = await assign(appointment.id);
      clock = new Date(startsAt.getTime() + HOUR);
      await expectCode(
        repos.letters.send(maya.id, activity.id, randomUUID(), {
          ...request,
          expectedDraftVersion: 0,
        }),
        "SEND_BLOCKED",
        "closed",
      );
    });
  });
});
