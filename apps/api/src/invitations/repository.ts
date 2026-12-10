import { createHash, randomBytes } from "node:crypto";
import type { InvitationView, IssuedInvitation, PersonRef } from "@between-sessions/contracts";
import type { PrismaClient } from "../generated/prisma/client.js";

const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const lifetimeMs = 7 * 24 * 60 * 60 * 1_000;
const personSelect = { id: true, name: true } as const;
const rosterSelect = {
  id: true, label: true, expiresAt: true, revokedAt: true, redeemedAt: true,
  redeemedBy: { select: personSelect },
} as const;

type Person = { id: string; name: string };
type RosterRow = {
  id: string; label: string; expiresAt: Date | null; revokedAt: Date | null;
  redeemedAt: Date | null; redeemedBy: Person | null;
};

export type InvitationRepository = {
  list(therapistId: string): Promise<InvitationView[]>;
  createDraft(therapistId: string, label: string): Promise<InvitationView>;
  create(therapistId: string, label: string): Promise<IssuedInvitation>;
  rotate(therapistId: string, id: string): Promise<IssuedInvitation | null>;
  revoke(therapistId: string, id: string): Promise<boolean>;
  preview(code: string, clientId: string): Promise<PersonRef | null>;
  redeem(code: string, clientId: string): Promise<PersonRef | null>;
  connections(clientId: string): Promise<PersonRef[]>;
};

function person(user: Person): PersonRef {
  return { id: user.id, displayName: user.name };
}

function view(row: RosterRow, now: Date): InvitationView {
  const status = row.redeemedAt ? "connected" : row.revokedAt ? "revoked" : !row.expiresAt ? "draft"
    : row.expiresAt <= now ? "expired" : "pending";
  return { id: row.id, label: row.label, status, expiresAt: row.expiresAt?.toISOString() ?? null,
    client: row.redeemedBy ? person(row.redeemedBy) : null };
}

function hash(code: string) {
  return createHash("sha256").update(code, "ascii").digest("hex");
}

function newCode(now: Date) {
  const code = Array.from(randomBytes(16), (byte) => alphabet[byte & 31]).join("");
  return { code, data: { codeHash: hash(code), expiresAt: new Date(now.getTime() + lifetimeMs) } };
}

class InactiveRelationship extends Error {}

export function createInvitationRepository(prisma: PrismaClient): InvitationRepository {
  return {
    async list(therapistId) {
      const [rows, links] = await prisma.$transaction([
        prisma.clientInvitation.findMany({ where: { therapistId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: rosterSelect }),
        prisma.therapistClient.findMany({ where: { therapistId, status: "active" },
          orderBy: { client: { name: "asc" } }, select: { id: true, client: { select: personSelect } } }),
      ], { isolationLevel: "RepeatableRead" });
      const now = new Date();
      const active = new Set(links.map(({ client }) => client.id));
      const seen = new Set<string>();
      const roster: InvitationView[] = [];
      for (const row of rows) {
        const invitation = view(row, now);
        if (invitation.client) {
          if (seen.has(invitation.client.id)) continue;
          seen.add(invitation.client.id);
          if (!active.has(invitation.client.id)) invitation.status = "disconnected";
        }
        roster.push(invitation);
      }
      for (const link of links) {
        if (!seen.has(link.client.id)) roster.push({ id: link.id, label: link.client.name,
          status: "connected", expiresAt: null, client: person(link.client) });
      }
      return roster;
    },

    async createDraft(therapistId, label) {
      const row = await prisma.clientInvitation.create({ data: { therapistId, label }, select: rosterSelect });
      return view(row, new Date());
    },

    async create(therapistId, label) {
      const now = new Date();
      const { code, data } = newCode(now);
      const row = await prisma.clientInvitation.create({
        data: { therapistId, label, ...data }, select: rosterSelect,
      });
      return { invitation: { ...view(row, now), expiresAt: data.expiresAt.toISOString() }, code };
    },

    async rotate(therapistId, id) {
      const now = new Date();
      const { code, data } = newCode(now);
      const [row] = await prisma.clientInvitation.updateManyAndReturn({
        where: { id, therapistId, redeemedAt: null, revokedAt: null }, data, select: rosterSelect,
      });
      return row ? { invitation: { ...view(row, now), expiresAt: data.expiresAt.toISOString() }, code } : null;
    },

    async revoke(therapistId, id) {
      const changed = await prisma.clientInvitation.updateMany({
        where: { id, therapistId, redeemedAt: null, revokedAt: null }, data: { revokedAt: new Date() },
      });
      return changed.count === 1;
    },

    async preview(code, clientId) {
      const invitation = await prisma.clientInvitation.findUnique({ where: { codeHash: hash(code) },
        select: { expiresAt: true, revokedAt: true, redeemedById: true, therapist: { select: personSelect } } });
      if (!invitation || invitation.revokedAt) return null;
      if (invitation.redeemedById) {
        if (invitation.redeemedById !== clientId) return null;
        const link = await prisma.therapistClient.findFirst({ where: { clientId,
          therapistId: invitation.therapist.id, status: "active" }, select: { id: true } });
        return link ? person(invitation.therapist) : null;
      }
      return invitation.expiresAt && invitation.expiresAt > new Date() ? person(invitation.therapist) : null;
    },

    async redeem(code, clientId) {
      try {
        return await prisma.$transaction(async (tx) => {
          // Lock the invitation before checking it so redemption and rotation serialize.
          const [row] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM client_invitations WHERE code_hash = ${hash(code)} FOR UPDATE
          `;
          if (!row) return null;
          const invitation = await tx.clientInvitation.findUniqueOrThrow({ where: { id: row.id },
            include: { therapist: { select: personSelect } } });
          const now = new Date();
          if (invitation.revokedAt || (invitation.redeemedById && invitation.redeemedById !== clientId)) return null;
          if (!invitation.redeemedById) {
            if (!invitation.expiresAt || invitation.expiresAt <= now) return null;
            await tx.$executeRaw`
              INSERT INTO therapist_clients (therapist_id, client_id)
              VALUES (${invitation.therapistId}, ${clientId})
              ON CONFLICT (therapist_id, client_id) DO NOTHING
            `;
          }
          const [link] = await tx.$queryRaw<{ status: string }[]>`
            SELECT status FROM therapist_clients
            WHERE therapist_id = ${invitation.therapistId} AND client_id = ${clientId}
            FOR SHARE
          `;
          if (link?.status !== "active") throw new InactiveRelationship();
          if (!invitation.redeemedById) {
            await tx.clientInvitation.update({ where: { id: row.id },
              data: { redeemedAt: now, redeemedById: clientId } });
          }
          return person(invitation.therapist);
        });
      } catch (error) {
        if (error instanceof InactiveRelationship) return null;
        throw error;
      }
    },

    async connections(clientId) {
      const links = await prisma.therapistClient.findMany({ where: { clientId, status: "active" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { therapist: { select: personSelect } } });
      return links.map(({ therapist }) => person(therapist));
    },
  };
}
