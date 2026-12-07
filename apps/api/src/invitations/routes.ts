import { Router } from "express";
import { z } from "zod";
import { CreateInvitationRequest, UseInvitationRequest } from "@between-sessions/contracts";
import { currentUser, noStore, requireRole, requireUser, sameOriginWrites } from "../auth/middleware.js";
import type { SessionResolver } from "../auth/session.js";
import { sendError } from "../http/errors.js";
import type { InvitationRepository } from "./repository.js";

export function createInvitationRoutes(
  repository: InvitationRepository,
  resolveSession: SessionResolver,
  allowedOrigins: string[],
) {
  const router = Router();
  const signedIn = requireUser(resolveSession);
  const therapist = requireRole("therapist");
  const client = requireRole("client");
  const trustedWrite = sameOriginWrites(allowedOrigins);
  const invitationId = z.uuid();

  router.use(["/workspace", "/invitations", "/client/connections"], noStore());

  router.get("/workspace", (_req, res) => { res.json({ connections: true }); });

  router.get("/invitations", signedIn, therapist, async (_req, res) => {
    res.json({ items: await repository.list(currentUser(res).id) });
  });

  router.post("/invitations", signedIn, therapist, trustedWrite, async (req, res) => {
    const input = CreateInvitationRequest.safeParse(req.body);
    if (!input.success) return sendError(res, 400, "invalid-input", "Enter a client name.");
    res.status(201).json(await repository.create(currentUser(res).id, input.data.label));
  });

  router.post("/invitations/drafts", signedIn, therapist, trustedWrite, async (req, res) => {
    const input = CreateInvitationRequest.safeParse(req.body);
    if (!input.success) return sendError(res, 400, "invalid-input", "Enter a client name.");
    res.status(201).json(await repository.createDraft(currentUser(res).id, input.data.label));
  });

  router.post("/invitations/:id/rotate", signedIn, therapist, trustedWrite, async (req, res) => {
    const id = invitationId.safeParse(req.params.id);
    if (!id.success) return sendError(res, 400, "invalid-id", "Invalid invitation ID.");
    const issued = await repository.rotate(currentUser(res).id, id.data);
    if (!issued) return sendError(res, 404, "not-found", "Invitation unavailable.");
    res.json(issued);
  });

  router.delete("/invitations/:id", signedIn, therapist, trustedWrite, async (req, res) => {
    const id = invitationId.safeParse(req.params.id);
    if (!id.success) return sendError(res, 400, "invalid-id", "Invalid invitation ID.");
    if (!(await repository.revoke(currentUser(res).id, id.data))) {
      return sendError(res, 404, "not-found", "Invitation unavailable.");
    }
    res.status(204).end();
  });

  for (const action of ["preview", "redeem"] as const) {
    router.post(`/invitations/${action}`, signedIn, client, trustedWrite, async (req, res) => {
      const input = UseInvitationRequest.safeParse(req.body);
      if (!input.success) return sendError(res, 400, "invalid-code", "Check the code and try again.");
      const match = await repository[action](input.data.code, currentUser(res).id);
      if (!match) return sendError(res, 404, "invitation-unavailable", "This code is unavailable. Ask your therapist for a new one.");
      res.json({ therapist: match });
    });
  }

  router.get("/client/connections", signedIn, client, async (_req, res) => {
    res.json({ therapists: await repository.connections(currentUser(res).id) });
  });

  return router;
}
