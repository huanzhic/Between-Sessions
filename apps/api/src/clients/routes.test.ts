import assert from "node:assert/strict";
import { test } from "node:test";
import { ClientPage } from "@between-sessions/contracts";
import { useTestServer } from "../test-support/server.js";
import type { ClientRepository } from "./repository.js";

const repository: ClientRepository = {
  async list(therapistId) {
    return therapistId === "therapist-1" ? [{ id: "client-1", displayName: "Maya Chen" }] : [];
  },
};

const api = useTestServer({ clientRepository: repository });

test("a therapist lists their linked clients", async () => {
  const res = await api.get("/clients", "therapist");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(ClientPage.parse(await res.json()), {
    items: [{ id: "client-1", displayName: "Maya Chen" }],
    nextCursor: null,
  });
});

test("another therapist sees none of them", async () => {
  const page = ClientPage.parse(await (await api.get("/clients", "otherTherapist")).json());
  assert.deepEqual(page.items, []);
});

test("clients cannot list clients", async () => {
  assert.equal((await api.get("/clients", "client")).status, 403);
  assert.equal((await api.get("/clients")).status, 401);
});
