import type { PrismaClient } from "../generated/prisma/client.js";
import type { SummarySourceItem } from "./provider.js";

type SummaryErrorCode = "NOT_FOUND" | "STALE_DRAFT" | "INVALID_QUESTION";

export class SummaryRepositoryError extends Error {
  constructor(public readonly code: SummaryErrorCode) {
    super(code);
    this.name = "SummaryRepositoryError";
  }
}

export type SummaryRepository = {
  // Loads only the selected answers, in question order, from the client's own draft.
  loadSource(
    clientId: string,
    activityId: string,
    expectedDraftVersion: number,
    selectedQuestionIds: string[],
  ): Promise<{ draftVersion: number; items: SummarySourceItem[] }>;
};

export function createSummaryRepository(prisma: PrismaClient): SummaryRepository {
  return {
    async loadSource(clientId, activityId, expectedDraftVersion, selectedQuestionIds) {
      const activity = await prisma.activity.findFirst({
        where: { id: activityId, therapistClient: { clientId, status: "active" } },
        select: {
          questions: { orderBy: { position: "asc" }, select: { id: true, prompt: true } },
        },
      });
      if (!activity) throw new SummaryRepositoryError("NOT_FOUND");

      const selected = new Set(selectedQuestionIds);
      const questions = activity.questions.filter((question) => selected.has(question.id));
      if (questions.length !== selected.size) {
        throw new SummaryRepositoryError("INVALID_QUESTION");
      }

      // Private writing is never loaded; only answers the client selected.
      const draft = await prisma.reflectionDraft.findUnique({
        where: { activityId_clientId: { activityId, clientId } },
        select: {
          version: true,
          answers: {
            where: { questionId: { in: questions.map((question) => question.id) } },
            select: { questionId: true, text: true },
          },
        },
      });
      const draftVersion = draft?.version ?? 0;
      if (draftVersion !== expectedDraftVersion) {
        throw new SummaryRepositoryError("STALE_DRAFT");
      }

      const answers = new Map(draft?.answers.map((answer) => [answer.questionId, answer.text]));
      return {
        draftVersion,
        items: questions.map((question) => ({
          questionId: question.id,
          prompt: question.prompt,
          answer: answers.get(question.id) ?? "",
        })),
      };
    },
  };
}
