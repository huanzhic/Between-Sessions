import { z } from "zod";
import { Id, Version, limits } from "./common.js";

export const SummarySectionKind = z.enum([
  "what_happened",
  "client_described_feelings",
  "topic_for_next_session",
]);

const SummaryItem = z.strictObject({
  text: z.string().trim().min(1).max(limits.letter),
  sourceQuestionIds: z.array(Id).min(1).max(limits.questionsPerActivity),
});

// What the model must return; validated before anything reaches the client.
export const ModelSummary = z.strictObject({
  sections: z
    .array(
      z.strictObject({
        kind: SummarySectionKind,
        items: z.array(SummaryItem).max(limits.summaryItemsPerSection),
      }),
    )
    .max(SummarySectionKind.options.length),
});

// Client-only private suggestion; never stored, never part of a therapist response.
export const SummarySuggestion = z.strictObject({
  sourceDraftVersion: Version,
  sections: ModelSummary.shape.sections,
});

export type SummarySectionKind = z.infer<typeof SummarySectionKind>;
export type ModelSummary = z.infer<typeof ModelSummary>;
export type SummarySuggestion = z.infer<typeof SummarySuggestion>;
