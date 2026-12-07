import type {
  AppointmentView,
  CreateAppointmentRequest,
  UpdateAppointmentRequest,
} from "@between-sessions/contracts";
import type { SessionUser } from "../auth/session.js";
import { activeLinksOf, lockActiveLink } from "../db/links.js";
import type { PrismaClient } from "../generated/prisma/client.js";
import { fetchSize, toPage, type Page, type PageCursor } from "../http/pagination.js";

type AppointmentErrorCode = "NOT_FOUND" | "STALE_APPOINTMENT";

export class AppointmentRepositoryError extends Error {
  constructor(public readonly code: AppointmentErrorCode) {
    super(code);
    this.name = "AppointmentRepositoryError";
  }
}

export type AppointmentRepository = {
  create(therapistId: string, input: CreateAppointmentRequest): Promise<AppointmentView>;
  list(user: SessionUser, cursor: PageCursor | null): Promise<Page<AppointmentView>>;
  update(
    therapistId: string,
    appointmentId: string,
    input: UpdateAppointmentRequest,
  ): Promise<AppointmentView>;
};

export const appointmentSelect = {
  id: true,
  startsAt: true,
  timeZone: true,
  status: true,
  version: true,
} as const;

export function toAppointmentView(row: {
  id: string;
  startsAt: Date;
  timeZone: string;
  status: string;
  version: number;
}): AppointmentView {
  if (row.status !== "scheduled" && row.status !== "canceled") {
    throw new Error("Invalid appointment status");
  }
  return {
    id: row.id,
    startsAt: row.startsAt.toISOString(),
    timeZone: row.timeZone,
    status: row.status,
    version: row.version,
  };
}

export function createAppointmentRepository(prisma: PrismaClient): AppointmentRepository {
  async function create(therapistId: string, input: CreateAppointmentRequest) {
    return prisma.$transaction(async (tx) => {
      const linkId = await lockActiveLink(tx, therapistId, input.clientId);
      if (!linkId) throw new AppointmentRepositoryError("NOT_FOUND");
      const row = await tx.appointment.create({
        data: {
          therapistClientId: linkId,
          startsAt: new Date(input.startsAt),
          timeZone: input.timeZone,
        },
        select: appointmentSelect,
      });
      return toAppointmentView(row);
    });
  }

  // Soonest first.
  async function list(user: SessionUser, cursor: PageCursor | null) {
    const rows = await prisma.appointment.findMany({
      where: {
        therapistClient: activeLinksOf(user),
        ...(cursor && {
          OR: [
            { startsAt: { gt: cursor.at } },
            { startsAt: cursor.at, id: { gt: cursor.id } },
          ],
        }),
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: fetchSize,
      select: appointmentSelect,
    });
    return toPage(rows, (row) => row.startsAt, toAppointmentView);
  }

  // Reschedule and cancel semantics are still pending team approval; this only
  // applies the requested fields when the caller saw the current version.
  async function update(
    therapistId: string,
    appointmentId: string,
    { expectedVersion, startsAt, timeZone, status }: UpdateAppointmentRequest,
  ) {
    const owned = {
      id: appointmentId,
      therapistClient: { therapistId, status: "active" },
    };
    return prisma.$transaction(async (tx) => {
      const updated = await tx.appointment.updateMany({
        where: { ...owned, version: expectedVersion },
        data: {
          ...(startsAt !== undefined && { startsAt: new Date(startsAt) }),
          ...(timeZone !== undefined && { timeZone }),
          ...(status !== undefined && { status }),
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) {
        const exists = await tx.appointment.findFirst({ where: owned, select: { id: true } });
        throw new AppointmentRepositoryError(exists ? "STALE_APPOINTMENT" : "NOT_FOUND");
      }
      const row = await tx.appointment.findUniqueOrThrow({
        where: { id: appointmentId },
        select: appointmentSelect,
      });
      return toAppointmentView(row);
    });
  }

  return { create, list, update };
}
