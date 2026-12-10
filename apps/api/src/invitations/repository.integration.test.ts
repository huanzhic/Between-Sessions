import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createInvitationRepository } from "./repository.js";

test("invitation persistence, rotation, revocation and concurrent redemption", {
  skip: process.env.RUN_DB_TESTS !== "1",
}, async () => {
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const { PrismaClient } = await import("../generated/prisma/client.js");
  const connectionString = process.env.DATABASE_URL;
  assert(connectionString, "Use a disposable test database with migrations applied");
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const [therapist, otherTherapist, client, otherClient] = Array.from({ length: 4 }, () => randomUUID());
  const ids = [therapist, otherTherapist, client, otherClient];
  try {
    await prisma.user.createMany({ data: ids.map((id, index) => ({ id, email: `${id}@example.test`,
      name: index < 2 ? "Dr. Lee" : "Taylor", role: index < 2 ? "therapist" : "client" })) });
    const repository = createInvitationRepository(prisma);
    const draft = await repository.createDraft(therapist, "Taylor");
    assert.equal(draft.status, "draft");
    assert.equal(draft.expiresAt, null);
    assert.deepEqual(await repository.list(therapist), [draft]);
    const issued = await repository.rotate(therapist, draft.id);
    assert(issued);
    assert.equal(issued.invitation.id, draft.id);
    assert.equal((await repository.list(therapist))[0]?.status, "pending");
    assert.deepEqual(await repository.list(otherTherapist), []);
    assert.equal(await repository.rotate(otherTherapist, issued.invitation.id), null);
    const rotated = await repository.rotate(therapist, issued.invitation.id);
    assert(rotated && rotated.code !== issued.code);
    assert.equal(await repository.redeem(issued.code, client), null);
    assert.equal((await repository.preview(rotated.code, client))?.id, therapist);
    assert.deepEqual(await repository.connections(client), []);
    const contenders = [client, otherClient];
    const attempts = await Promise.all(contenders.map((id) => repository.redeem(rotated.code, id)));
    assert.equal(attempts.filter(Boolean).length, 1);
    const winner = contenders[attempts.findIndex(Boolean)];
    const loser = contenders.find((id) => id !== winner)!;
    const after = (await createInvitationRepository(prisma).list(therapist))[0];
    assert.equal(after.status, "connected");
    assert.equal(after.client?.id, winner);
    assert.equal((await repository.redeem(rotated.code, winner))?.id, therapist);
    assert.equal(await repository.preview(rotated.code, loser), null);
    assert.equal(await repository.revoke(therapist, rotated.invitation.id), false);
    assert.equal(await prisma.therapistClient.count({ where: { therapistId: therapist } }), 1);
    assert.deepEqual(await repository.connections(winner), [{ id: therapist, displayName: "Dr. Lee" }]);

    const revoked = await repository.create(therapist, "Revoked");
    assert.equal(await repository.revoke(therapist, revoked.invitation.id), true);
    assert.equal(await repository.redeem(revoked.code, loser), null);
    const expires = await repository.create(therapist, "Expired");
    await prisma.clientInvitation.update({ where: { id: expires.invitation.id }, data: { expiresAt: new Date(0) } });
    assert.equal(await repository.preview(expires.code, loser), null);
    assert.equal(await repository.redeem(expires.code, loser), null);
    assert((await repository.list(therapist)).some((row) => row.id === expires.invitation.id && row.status === "expired"));

    await prisma.therapistClient.create({ data: { therapistId: otherTherapist, clientId: loser } });
    const existing = await repository.list(otherTherapist);
    assert.equal(existing[0]?.status, "connected");
    assert.equal(existing[0]?.client?.id, loser);
  } finally {
    await prisma.clientInvitation.deleteMany({ where: { therapistId: { in: ids } } });
    await prisma.therapistClient.deleteMany({ where: { therapistId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.$disconnect();
  }
});
