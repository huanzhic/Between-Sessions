import type { PersonRef } from "@between-sessions/contracts";
import type { PrismaClient } from "../generated/prisma/client.js";

export type ClientRepository = {
  list(therapistId: string): Promise<PersonRef[]>;
};

export function createClientRepository(prisma: PrismaClient): ClientRepository {
  return {
    async list(therapistId) {
      const links = await prisma.therapistClient.findMany({
        where: { therapistId, status: "active" },
        orderBy: { client: { name: "asc" } },
        select: { client: { select: { id: true, name: true } } },
      });
      return links.map(({ client }) => ({ id: client.id, displayName: client.name }));
    },
  };
}
