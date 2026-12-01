import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { createDraftRepository } from "./repository.js";

test("Prisma P2028 becomes TRANSACTION_TIMEOUT", async () => {
  const prisma = {
    $transaction: async () => {
      throw new Prisma.PrismaClientKnownRequestError(
        "Transaction timed out",
        {
          code: "P2028",
          clientVersion: "test",
        },
      );
    },
  } as unknown as PrismaClient;

  const repository = createDraftRepository(prisma);

  await assert.rejects(
    repository.saveDraft(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      {
        expectedVersion: 0,
        answers: [],
        privateWriting: "",
        summary: {
          text: "",
          origin: "manual",
        },
      },
    ),
    {
      name: "DraftRepositoryError",
      code: "TRANSACTION_TIMEOUT",
    },
  );
});