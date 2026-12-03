import { Router, type Response } from "express";
import { SendLetterRequest, type SendBlockedReason } from "@between-sessions/contracts";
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
import { LetterRepositoryError, type LetterRepository } from "./repository.js";

const idempotencyKeyPattern = /^[\x21-\x7e]{1,255}$/;

const blockedErrors: Record<SendBlockedReason, [code: string, message: string]> = {
  "not-open": ["window-not-open", "Sending is not open yet. Your letter is still saved privately."],
  closed: ["window-closed", "Sending has closed for this appointment. Your letter is still saved privately."],
  canceled: ["appointment-canceled", "This appointment was canceled. Your letter is still saved privately."],
  "already-sent": ["already-sent", "A letter was already sent for this activity."],
  "policy-unconfirmed": ["policy-unconfirmed", "Sending is not available yet. Your letter is still saved privately."],
};

const reviewAgain = "Review your letter again before sending.";

function sendFailure(res: Response, error: unknown) {
  if (!(error instanceof LetterRepositoryError)) throw error;
  switch (error.code) {
    case "NOT_FOUND":
      return sendError(res, 404, "not-found", "Activity not found.");
    case "RECIPIENT_CHANGED":
      return sendError(res, 409, "recipient-changed", `The recipient has changed. ${reviewAgain}`);
    case "STALE_DRAFT":
      return sendError(res, 409, "stale-draft", `Your draft has changed. ${reviewAgain}`);
    case "STALE_APPOINTMENT":
      return sendError(res, 409, "stale-appointment", `The appointment has changed. ${reviewAgain}`);
    case "STALE_POLICY":
      return sendError(res, 409, "stale-policy", `The sending rules have changed. ${reviewAgain}`);
    case "IDEMPOTENCY_CONFLICT":
      return sendError(
        res, 409, "idempotency-conflict",
        "This send request was already used for a different letter.",
      );
    case "SEND_BLOCKED": {
      const [code, message] = blockedErrors[error.reason ?? "policy-unconfirmed"];
      return sendError(res, 422, code, message);
    }
    case "TRANSACTION_TIMEOUT":
      return sendError(
        res, 503, "transaction-timeout",
        "Unable to send right now. Your letter was not sent; please try again.",
      );
  }
}

export function createLetterRoutes(
  repository: LetterRepository,
  resolveSession: SessionResolver,
  allowedOrigins: string[],
) {
  const router = Router();

  router.use(
    ["/activities/:id/send-availability", "/activities/:id/letters", "/letters", "/inbox"],
    noStore(),
  );

  router.get(
    "/activities/:id/send-availability",
    requireUser(resolveSession),
    requireRole("client"),
    async (req, res) => {
      if (!isUuid(req.params.id)) {
        return sendError(res, 400, "invalid-id", "Invalid activity ID.");
      }
      const availability = await repository.availability(currentUser(res).id, req.params.id);
      if (!availability) return sendError(res, 404, "not-found", "Activity not found.");
      res.json(availability);
    },
  );

  router.post(
    "/activities/:id/letters",
    requireUser(resolveSession),
    requireRole("client"),
    sameOriginWrites(allowedOrigins),
    async (req, res) => {
      if (!isUuid(req.params.id)) {
        return sendError(res, 400, "invalid-id", "Invalid activity ID.");
      }
      const key = req.get("Idempotency-Key");
      if (key === undefined) {
        return sendError(res, 400, "missing-idempotency-key", "An Idempotency-Key header is required.");
      }
      if (!idempotencyKeyPattern.test(key)) {
        return sendError(res, 400, "invalid-idempotency-key", "Invalid Idempotency-Key header.");
      }
      const parsed = SendLetterRequest.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 400, "invalid-input", "Invalid letter data.");
      }
      try {
        const { letter, replayed } = await repository.send(
          currentUser(res).id,
          req.params.id,
          key,
          parsed.data,
        );
        res.status(replayed ? 200 : 201).json(letter);
      } catch (error) {
        sendFailure(res, error);
      }
    },
  );

  router.get("/letters/:id", requireUser(resolveSession), async (req, res) => {
    if (!isUuid(req.params.id)) {
      return sendError(res, 400, "invalid-id", "Invalid letter ID.");
    }
    const letter = await repository.get(currentUser(res), req.params.id);
    if (!letter) return sendError(res, 404, "not-found", "Letter not found.");
    res.json(letter);
  });

  router.get(
    "/inbox",
    requireUser(resolveSession),
    requireRole("therapist"),
    async (req, res) => {
      const cursor = readCursor(req.query.cursor);
      if (cursor === undefined) {
        return sendError(res, 400, "invalid-cursor", "Invalid page cursor.");
      }
      res.json(pageBody(await repository.inbox(currentUser(res).id, cursor)));
    },
  );

  return router;
}
