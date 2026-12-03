import { Router, type Response } from "express";
import { CreateAppointmentRequest, UpdateAppointmentRequest } from "@between-sessions/contracts";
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
import { AppointmentRepositoryError, type AppointmentRepository } from "./repository.js";

function repositoryError(res: Response, error: unknown) {
  if (!(error instanceof AppointmentRepositoryError)) throw error;
  switch (error.code) {
    case "NOT_FOUND":
      return sendError(res, 404, "not-found", "Appointment not found.");
    case "STALE_APPOINTMENT":
      return sendError(
        res, 409, "stale-appointment",
        "This appointment has changed. Refresh before editing.",
      );
  }
}

export function createAppointmentRoutes(
  repository: AppointmentRepository,
  resolveSession: SessionResolver,
  allowedOrigins: string[],
) {
  const router = Router();

  router.use("/appointments", noStore());

  router.post(
    "/appointments",
    requireUser(resolveSession),
    requireRole("therapist"),
    sameOriginWrites(allowedOrigins),
    async (req, res) => {
      const parsed = CreateAppointmentRequest.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 400, "invalid-input", "Invalid appointment data.");
      }
      try {
        res.status(201).json(await repository.create(currentUser(res).id, parsed.data));
      } catch (error) {
        repositoryError(res, error);
      }
    },
  );

  router.get("/appointments", requireUser(resolveSession), async (req, res) => {
    const cursor = readCursor(req.query.cursor);
    if (cursor === undefined) {
      return sendError(res, 400, "invalid-cursor", "Invalid page cursor.");
    }
    res.json(pageBody(await repository.list(currentUser(res), cursor)));
  });

  router.patch(
    "/appointments/:id",
    requireUser(resolveSession),
    requireRole("therapist"),
    sameOriginWrites(allowedOrigins),
    async (req, res) => {
      if (!isUuid(req.params.id)) {
        return sendError(res, 400, "invalid-id", "Invalid appointment ID.");
      }
      const parsed = UpdateAppointmentRequest.safeParse(req.body);
      const { startsAt, timeZone, status } = parsed.data ?? {};
      if (!parsed.success || (startsAt ?? timeZone ?? status) === undefined) {
        return sendError(res, 400, "invalid-input", "Invalid appointment data.");
      }
      try {
        res.json(await repository.update(currentUser(res).id, req.params.id, parsed.data));
      } catch (error) {
        repositoryError(res, error);
      }
    },
  );

  return router;
}
