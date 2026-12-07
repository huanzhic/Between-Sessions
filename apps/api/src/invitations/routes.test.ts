import assert from "node:assert/strict";
import { test } from "node:test";
import { createApiServer } from "../server.js";
import type { SessionUser } from "../auth/session.js";
import type { InvitationRepository } from "./repository.js";

const therapist: SessionUser = { id: "therapist", role: "therapist", displayName: "Dr. Lee" };
const client: SessionUser = { id: "client", role: "client", displayName: "Taylor" };
const code = "23456789ABCDEFGH";

test("invitation routes enforce role, origin and session-derived identity", async (t) => {
  const seen: [string, string][] = [];
  const repository: InvitationRepository = {
    list: async () => [],
    createDraft: async (therapistId, label) => {
      seen.push([therapistId, label]);
      return { id: "draft", label, status: "draft", expiresAt: null, client: null };
    },
    create: async (therapistId, label) => {
      seen.push([therapistId, label]);
      return { code, invitation: { id: "invitation", label, status: "pending", expiresAt: new Date().toISOString(), client: null } };
    },
    rotate: async () => null,
    revoke: async () => false,
    preview: async () => null,
    redeem: async (value, clientId) => {
      seen.push([clientId, value]);
      return { id: therapist.id, displayName: therapist.displayName };
    },
    connections: async () => [],
  };
  const origin = "https://between-sessions.test";
  const server = createApiServer((_req, res) => { res.sendStatus(404); }, {
    invitationRepository: repository,
    allowedOrigins: [origin],
    resolveSession: async (req) => ({ therapist, client })[req.headers.cookie?.slice(8) as "therapist" | "client"] ?? null,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.close(); });
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  function post(path: string, body: object, role?: string, callerOrigin = origin) {
    return fetch(`${base}${path}`, { method: "POST", headers: {
      "Content-Type": "application/json", Origin: callerOrigin, ...(role && { Cookie: `session=${role}` }),
    }, body: JSON.stringify(body) });
  }
  assert.equal((await post("/invitations", { label: "Taylor" })).status, 401);
  assert.equal((await post("/invitations", { label: "Taylor" }, "client")).status, 403);
  assert.equal((await post("/invitations", { label: "Taylor" }, "therapist", "https://other.test")).status, 403);
  assert.equal((await post("/invitations/redeem", { code }, "therapist")).status, 403);
  assert.equal((await post("/invitations/redeem", { code, clientId: "another" }, "client")).status, 400);
  assert.deepEqual(await (await fetch(`${base}/workspace`)).json(), { connections: true });
  const draft = await post("/invitations/drafts", { label: "Jordan" }, "therapist");
  assert.equal(draft.status, 201);
  assert.deepEqual(await draft.json(), { id: "draft", label: "Jordan", status: "draft", expiresAt: null, client: null });
  const issued = await post("/invitations", { label: " Taylor " }, "therapist");
  assert.equal(issued.status, 201);
  assert.equal(issued.headers.get("cache-control"), "no-store");
  assert.equal((await post("/invitations/redeem", { code: "2345-6789-abcd-efgh" }, "client")).status, 200);
  assert.deepEqual(seen, [["therapist", "Jordan"], ["therapist", "Taylor"], ["client", code]]);
});
