import { Router } from "express";
import { AiSummaryRequest, type SummarySuggestion } from "@between-sessions/contracts";
import {
  currentUser,
  noStore,
  requireRole,
  requireUser,
  sameOriginWrites,
} from "../auth/middleware.js";
import type { SessionResolver } from "../auth/session.js";
import { sendError } from "../http/errors.js";
import { isUuid } from "../http/pagination.js";
import {
  SummaryProviderError,
  validateModelSummary,
  type SummaryProvider,
  type SummaryProviderErrorCode,
} from "./provider.js";
import { SummaryRepositoryError, type SummaryRepository } from "./repository.js";

// Every failure keeps the client's saved work and the manual path open.
const couldNotSummarize =
  "We couldn't create a summary. Your saved answers are unchanged. You can write your own summary or try again.";

const providerErrors: Record<SummaryProviderErrorCode, [status: number, code: string]> = {
  "rate-limited": [429, "rate-limited"],
  unavailable: [503, "ai-unavailable"],
  timeout: [504, "timeout"],
  "invalid-output": [502, "invalid-output"],
};

export function createSummaryRoutes(
  repository: SummaryRepository,
  provider: SummaryProvider | undefined,
  resolveSession: SessionResolver,
  allowedOrigins: string[],
) {
  const router = Router();

  router.post(
    "/activities/:id/ai-summary",
    noStore(),
    requireUser(resolveSession),
    requireRole("client"),
    sameOriginWrites(allowedOrigins),
    async (req, res) => {
      if (!isUuid(req.params.id)) {
        return sendError(res, 400, "invalid-id", "Invalid activity ID.");
      }
      const parsed = AiSummaryRequest.safeParse(req.body);
      if (!parsed.success) {
        return sendError(res, 400, "invalid-input", "Invalid summary request.");
      }
      if (!provider) {
        return sendError(res, 503, "ai-unavailable", couldNotSummarize);
      }

      let source: Awaited<ReturnType<SummaryRepository["loadSource"]>>;
      try {
        source = await repository.loadSource(
          currentUser(res).id,
          req.params.id,
          parsed.data.expectedDraftVersion,
          [...new Set(parsed.data.selectedQuestionIds)],
        );
      } catch (error) {
        if (!(error instanceof SummaryRepositoryError)) throw error;
        switch (error.code) {
          case "NOT_FOUND":
            return sendError(res, 404, "not-found", "Activity not found.");
          case "STALE_DRAFT":
            return sendError(
              res, 409, "stale-draft",
              "Your draft has changed. Save or refresh, then ask again.",
            );
          case "INVALID_QUESTION":
            return sendError(res, 400, "invalid-question", "Invalid question.");
        }
      }

      const items = source.items.filter((item) => item.answer.trim() !== "");
      if (items.length === 0) {
        return sendError(
          res, 422, "nothing-to-summarize",
          "The selected answers are empty. You can write your own summary instead.",
        );
      }

      let raw: unknown;
      try {
        raw = await provider.summarize(items);
      } catch (error) {
        if (!(error instanceof SummaryProviderError)) throw error;
        const [status, code] = providerErrors[error.code];
        return sendError(res, status, code, couldNotSummarize);
      }

      const summary = validateModelSummary(raw, new Set(items.map((item) => item.questionId)));
      if (!summary) {
        return sendError(res, 502, "invalid-output", couldNotSummarize);
      }

      // A private suggestion only: nothing is saved over the draft or sent.
      const body: SummarySuggestion = {
        sourceDraftVersion: source.draftVersion,
        sections: summary.sections,
      };
      res.json(body);
    },
  );

  return router;
}
