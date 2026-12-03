import { createHash } from "node:crypto";
import type {
  SendAvailability,
  SendBlockedReason,
  SendLetterRequest,
  SentLetterView,
} from "@between-sessions/contracts";
import type { SessionUser } from "../auth/session.js";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { fetchSize, toPage, type Page, type PageCursor } from "../http/pagination.js";
import type { PolicyAppointment, SendPolicy } from "../policy/send-policy.js";

type LetterErrorCode =
  | "NOT_FOUND"
  | "RECIPIENT_CHANGED"
  | "STALE_DRAFT"
  | "STALE_APPOINTMENT"
  | "STALE_POLICY"
  | "IDEMPOTENCY_CONFLICT"
  | "SEND_BLOCKED"
  | "TRANSACTION_TIMEOUT";

export class LetterRepositoryError extends Error {
  constructor(
    public readonly code: LetterErrorCode,
    // Set for SEND_BLOCKED: why the send policy refused.
    public readonly reason?: SendBlockedReason,
  ) {
    super(code);
    this.name = "LetterRepositoryError";
  }
}

export type LetterRepository = {
  availability(clientId: string, activityId: string): Promise<SendAvailability | null>;
  send(
    clientId: string,
    activityId: string,
    idempotencyKey: string,
    input: SendLetterRequest,
  ): Promise<{ letter: SentLetterView; replayed: boolean }>;
  get(user: SessionUser, letterId: string): Promise<SentLetterView | null>;
  inbox(therapistId: string, cursor: PageCursor | null): Promise<Page<SentLetterView>>;
};

export type LetterRepositoryOptions = {
  policy: SendPolicy;
  // The server clock; tests inject a fixed one. Never taken from a request.
  now?: () => Date;
};

const letterSelect = {
  id: true,
  activityId: true,
  appointmentId: true,
  approvedBody: true,
  sentAt: true,
  client: { select: { id: true, name: true } },
  therapist: { select: { id: true, name: true } },
} as const;

// An allowlisted snapshot: no source version, draft or policy fields.
function toLetterView(row: {
  id: string;
  activityId: string;
  appointmentId: string;
  approvedBody: string;
  sentAt: Date;
  client: { id: string; name: string };
  therapist: { id: string; name: string };
}): SentLetterView {
  return {
    id: row.id,
    activityId: row.activityId,
    appointmentId: row.appointmentId,
    sender: { id: row.client.id, displayName: row.client.name },
    recipient: { id: row.therapist.id, displayName: row.therapist.name },
    approvedBody: row.approvedBody,
    sentAt: row.sentAt.toISOString(),
  };
}

function toPolicyAppointment(row: { startsAt: Date; status: string; version: number }): PolicyAppointment {
  if (row.status !== "scheduled" && row.status !== "canceled") {
    throw new Error("Invalid appointment status");
  }
  return { startsAt: row.startsAt, status: row.status, version: row.version };
}

// Same key with the same request returns the original letter; a different request is a conflict.
function hashRequest(input: SendLetterRequest): string {
  const fields = [
    input.recipientId,
    input.approvedBody,
    input.expectedDraftVersion,
    input.expectedAppointmentVersion,
    input.expectedPolicyVersion,
  ];
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

export function createLetterRepository(
  prisma: PrismaClient,
  { policy, now = () => new Date() }: LetterRepositoryOptions,
): LetterRepository {
  async function alreadySent(
    db: Pick<PrismaClient, "sentLetter">,
    clientId: string,
    activityId: string,
  ) {
    return (await db.sentLetter.count({ where: { activityId, clientId } })) > 0;
  }

  async function availability(clientId: string, activityId: string) {
    const activity = await prisma.activity.findFirst({
      where: { id: activityId, therapistClient: { clientId, status: "active" } },
      select: { appointment: { select: { startsAt: true, status: true, version: true } } },
    });
    if (!activity) return null;
    return policy.evaluate({
      appointment: toPolicyAppointment(activity.appointment),
      now: now(),
      alreadySent: await alreadySent(prisma, clientId, activityId),
    });
  }

  async function send(
    clientId: string,
    activityId: string,
    idempotencyKey: string,
    input: SendLetterRequest,
  ) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          // Locking the activity serializes sends for it, so the idempotency and
          // one-letter checks below see any concurrent send's committed result.
          // The link is share-locked so it cannot be deactivated mid-send.
          const [activity] = await tx.$queryRaw<
            { therapist_client_id: string; appointment_id: string; therapist_id: string }[]
          >`
            SELECT a.therapist_client_id, a.appointment_id, tc.therapist_id
            FROM activities a
            JOIN therapist_clients tc ON tc.id = a.therapist_client_id
            WHERE a.id = ${activityId}::uuid
              AND tc.client_id = ${clientId}
              AND tc.status = 'active'
            FOR UPDATE OF a
            FOR SHARE OF tc
          `;
          if (!activity) throw new LetterRepositoryError("NOT_FOUND");

          const bodyHash = hashRequest(input);
          const previous = await tx.sendIdempotency.findUnique({
            where: {
              actorId_activityId_key: { actorId: clientId, activityId, key: idempotencyKey },
            },
            select: { bodyHash: true, letter: { select: letterSelect } },
          });
          if (previous) {
            if (previous.bodyHash !== bodyHash) {
              throw new LetterRepositoryError("IDEMPOTENCY_CONFLICT");
            }
            return { letter: toLetterView(previous.letter), replayed: true };
          }

          if (input.recipientId !== activity.therapist_id) {
            throw new LetterRepositoryError("RECIPIENT_CHANGED");
          }

          // Share-locked so a concurrent reschedule waits until this send commits.
          const [appointmentRow] = await tx.$queryRaw<
            { starts_at: Date; status: string; version: number }[]
          >`
            SELECT starts_at, status, version
            FROM appointments
            WHERE id = ${activity.appointment_id}::uuid
            FOR SHARE
          `;
          const appointment = toPolicyAppointment({
            startsAt: appointmentRow!.starts_at,
            status: appointmentRow!.status,
            version: appointmentRow!.version,
          });
          if (appointment.version !== input.expectedAppointmentVersion) {
            throw new LetterRepositoryError("STALE_APPOINTMENT");
          }
          if (input.expectedPolicyVersion !== policy.version) {
            throw new LetterRepositoryError("STALE_POLICY");
          }

          const draft = await tx.reflectionDraft.findUnique({
            where: { activityId_clientId: { activityId, clientId } },
            select: { version: true },
          });
          if ((draft?.version ?? 0) !== input.expectedDraftVersion) {
            throw new LetterRepositoryError("STALE_DRAFT");
          }

          const sentAt = now();
          const verdict = policy.evaluate({
            appointment,
            now: sentAt,
            alreadySent: await alreadySent(tx, clientId, activityId),
          });
          if (!verdict.allowed) {
            throw new LetterRepositoryError("SEND_BLOCKED", verdict.reason);
          }

          // The approved body is copied; later draft edits never reach this row.
          const letter = await tx.sentLetter.create({
            data: {
              activityId,
              appointmentId: activity.appointment_id,
              clientId,
              therapistId: activity.therapist_id,
              therapistClientId: activity.therapist_client_id,
              approvedBody: input.approvedBody,
              sourceVersion: input.expectedDraftVersion,
              policyVersion: policy.version,
              sentAt,
            },
            select: letterSelect,
          });
          await tx.sendIdempotency.create({
            data: { actorId: clientId, activityId, key: idempotencyKey, bodyHash, letterId: letter.id },
          });
          return { letter: toLetterView(letter), replayed: false };
        },
        { maxWait: 5000, timeout: 15000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2028") {
        throw new LetterRepositoryError("TRANSACTION_TIMEOUT");
      }
      throw error;
    }
  }

  // Only the sender or the exact recipient, while their link is active.
  async function get(user: SessionUser, letterId: string) {
    const row = await prisma.sentLetter.findFirst({
      where: {
        id: letterId,
        ...(user.role === "therapist" ? { therapistId: user.id } : { clientId: user.id }),
        relationship: { status: "active" },
      },
      select: letterSelect,
    });
    return row ? toLetterView(row) : null;
  }

  // Newest first.
  async function inbox(therapistId: string, cursor: PageCursor | null) {
    const rows = await prisma.sentLetter.findMany({
      where: {
        therapistId,
        relationship: { status: "active" },
        ...(cursor && {
          OR: [
            { sentAt: { lt: cursor.at } },
            { sentAt: cursor.at, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ sentAt: "desc" }, { id: "desc" }],
      take: fetchSize,
      select: letterSelect,
    });
    return toPage(rows, (row) => row.sentAt, toLetterView);
  }

  return { availability, send, get, inbox };
}
