import { Router } from "express";
import { CreateActivityRequest } from "@between-sessions/contracts";
import {
  currentUser,
  noStore,
  requireRole,
  requireUser,
  sameOriginWrites,
} from "../auth/middleware.js";
import type { SessionResolver } from "../auth/session.js";
import { sendError } from "../http/errors.js";
import { isUuid, pageBody, readCursor } from "../http/pagination.js";
import { ActivityRepositoryError, type ActivityRepository } from "./repository.js";

export function createActivityRoutes(
  repository: ActivityRepository,
  resolveSession: SessionResolver,
  allowedOrigins: string[],
) {
  const router = Router();

  router.use("/activities", noStore());

  router.post(
    "/activities",
    requireUser(resolveSession),
    requireRole("therapist"),
    sameOriginWrites(allowedOrigins),
    async (req, res) => {
      const parsed = CreateActivityRequest.safeParse(req.body);
      if (!parsed.success || !isUuid(parsed.data.appointmentId)) {
        return sendError(res, 400, "invalid-input", "Invalid activity data.");
      }
      try {
        res.status(201).json(await repository.create(currentUser(res).id, parsed.data));
      } catch (error) {
        // An unlinked client and another link's appointment look the same to the caller.
        if (error instanceof ActivityRepositoryError) {
          return sendError(res, 404, "not-found", "Client or appointment not found.");
        }
        throw error;
      }
    },
  );

  router.get("/activities", requireUser(resolveSession), async (req, res) => {
    const cursor = readCursor(req.query.cursor);
    if (cursor === undefined) {
      return sendError(res, 400, "invalid-cursor", "Invalid page cursor.");
    }
    res.json(pageBody(await repository.list(currentUser(res), cursor)));
  });

  router.get("/activities/:id", requireUser(resolveSession), async (req, res) => {
    if (!isUuid(req.params.id)) {
      return sendError(res, 400, "invalid-id", "Invalid activity ID.");
    }
    const activity = await repository.get(currentUser(res), req.params.id);
    if (!activity) return sendError(res, 404, "not-found", "Activity not found.");
    res.json(activity);
  });

  return router;
}
