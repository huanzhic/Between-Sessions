import { ModelSummary } from "@between-sessions/contracts";

// One selected, non-blank answer and the question it responds to.
export type SummarySourceItem = { questionId: string; prompt: string; answer: string };

export type SummaryProviderErrorCode = "rate-limited" | "unavailable" | "timeout" | "invalid-output";

export class SummaryProviderError extends Error {
  constructor(public readonly code: SummaryProviderErrorCode) {
    super(code);
    this.name = "SummaryProviderError";
  }
}

// Returns the model's structured output as-is; callers validate it with validateModelSummary.
export interface SummaryProvider {
  summarize(items: SummarySourceItem[]): Promise<unknown>;
}

// Accepts only the agreed shape, citing only questions that were sent to the model.
export function validateModelSummary(raw: unknown, sentQuestionIds: Set<string>): ModelSummary | null {
  const parsed = ModelSummary.safeParse(raw);
  if (!parsed.success) return null;
  const citesOnlySent = parsed.data.sections.every((section) =>
    section.items.every((item) => item.sourceQuestionIds.every((id) => sentQuestionIds.has(id))),
  );
  return citesOnlySent ? parsed.data : null;
}
