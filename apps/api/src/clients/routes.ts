import { Router } from "express";
import { currentUser, noStore, requireRole, requireUser } from "../auth/middleware.js";
import type { SessionResolver } from "../auth/session.js";
import type { ClientRepository } from "./repository.js";

export function createClientRoutes(repository: ClientRepository, resolveSession: SessionResolver) {
  const router = Router();

  // A therapist has few linked clients, so this is a single page.
  router.get(
    "/clients",
    noStore(),
    requireUser(resolveSession),
    requireRole("therapist"),
    async (_req, res) => {
      res.json({ items: await repository.list(currentUser(res).id), nextCursor: null });
    },
  );

  return router;
}
