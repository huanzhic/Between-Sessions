import type { SessionUser } from "../auth/session.js";
import type { Prisma } from "../generated/prisma/client.js";

// Prisma filter for the active therapist–client links the user belongs to, from either side.
export function activeLinksOf(user: SessionUser) {
  return user.role === "therapist"
    ? { therapistId: user.id, status: "active" }
    : { clientId: user.id, status: "active" };
}

// Holds the active link until the transaction ends so it cannot be deactivated mid-write.
export async function lockActiveLink(
  tx: Prisma.TransactionClient,
  therapistId: string,
  clientId: string,
): Promise<string | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id
    FROM therapist_clients
    WHERE therapist_id = ${therapistId}
      AND client_id = ${clientId}
      AND status = 'active'
    FOR SHARE
  `;
  return rows[0]?.id ?? null;
}
