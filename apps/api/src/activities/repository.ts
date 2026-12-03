import type { ActivityView, CreateActivityRequest } from "@between-sessions/contracts";
import { appointmentSelect, toAppointmentView } from "../appointments/repository.js";
import type { SessionUser } from "../auth/session.js";
import { activeLinksOf, lockActiveLink } from "../db/links.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { fetchSize, toPage, type Page, type PageCursor } from "../http/pagination.js";

type ActivityErrorCode = "NOT_FOUND" | "APPOINTMENT_NOT_FOUND";

export class ActivityRepositoryError extends Error {
  constructor(public readonly code: ActivityErrorCode) {
    super(code);
    this.name = "ActivityRepositoryError";
  }
}

export type ActivityRepository = {
  create(therapistId: string, input: CreateActivityRequest): Promise<ActivityView>;
  list(user: SessionUser, cursor: PageCursor | null): Promise<Page<ActivityView>>;
  get(user: SessionUser, activityId: string): Promise<ActivityView | null>;
};

const activitySelect = {
  id: true,
  topic: true,
  version: true,
  createdAt: true,
  appointment: { select: appointmentSelect },
  questions: {
    orderBy: { position: "asc" },
    select: { id: true, prompt: true, position: true },
  },
  therapistClient: {
    select: { therapist: { select: { id: true, name: true } } },
  },
} as const;

function toActivityView(row: {
  id: string;
  topic: string;
  version: number;
  appointment: Parameters<typeof toAppointmentView>[0];
  questions: ActivityView["questions"];
  therapistClient: { therapist: { id: string; name: string } };
}): ActivityView {
  const { therapist } = row.therapistClient;
  return {
    id: row.id,
    topic: row.topic,
    appointment: toAppointmentView(row.appointment),
    questions: row.questions,
    recipient: { id: therapist.id, displayName: therapist.name },
    version: row.version,
  };
}

export function createActivityRepository(prisma: PrismaClient): ActivityRepository {
  async function create(therapistId: string, input: CreateActivityRequest) {
    return prisma.$transaction(async (tx) => {
      const linkId = await lockActiveLink(tx, therapistId, input.clientId);
      if (!linkId) throw new ActivityRepositoryError("NOT_FOUND");

      const appointment = await tx.appointment.findFirst({
        where: { id: input.appointmentId, therapistClientId: linkId },
        select: { id: true },
      });
      if (!appointment) throw new ActivityRepositoryError("APPOINTMENT_NOT_FOUND");

      const row = await tx.activity.create({
        data: {
          therapistClientId: linkId,
          appointmentId: appointment.id,
          topic: input.topic,
          // Set here rather than by the database so the value has the millisecond
          // precision the page cursor carries.
          createdAt: new Date(),
          questions: { create: input.questions },
        },
        select: activitySelect,
      });
      return toActivityView(row);
    });
  }

  // Newest first.
  async function list(user: SessionUser, cursor: PageCursor | null) {
    const rows = await prisma.activity.findMany({
      where: {
        therapistClient: activeLinksOf(user),
        ...(cursor && {
          OR: [
            { createdAt: { lt: cursor.at } },
            { createdAt: cursor.at, id: { lt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: fetchSize,
      select: activitySelect,
    });
    return toPage(rows, (row) => row.createdAt, toActivityView);
  }

  async function get(user: SessionUser, activityId: string) {
    const row = await prisma.activity.findFirst({
      where: { id: activityId, therapistClient: activeLinksOf(user) },
      select: activitySelect,
    });
    return row ? toActivityView(row) : null;
  }

  return { create, list, get };
}
