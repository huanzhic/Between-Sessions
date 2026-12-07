import { readFileSync } from "node:fs";
import {
  WeeklySummaryContent, WeeklySummarySources, reportSectionOrder, weeklySourceIds, weeklyTaskProgress,
  type WeeklySummarySuggestion,
} from "@between-sessions/contracts";
import { requestDeepSeek, type DeepSeekConfig } from "./deepseek.js";
import { SummaryError } from "./error.js";

export async function requestWeeklySections(
  data: object, ids: ReadonlySet<string>, config: DeepSeekConfig, request: typeof fetch,
  instruction = "",
) {
  const result = await requestDeepSeek(config, {
    response_format: { type: "json_object" },
    max_tokens: 3_000,
    messages: [
      { role: "system", content: readFileSync(new URL("../../../../ai-summary-prompt-v0.1.md", import.meta.url), "utf8") + instruction },
      { role: "user", content: JSON.stringify(data) },
    ],
  }, request);
  if (result.finishReason !== "stop" || result.content.length > 40_000) {
    throw new SummaryError(502, "invalid_output", "The interval summary was incomplete. Try again.");
  }
  let content: unknown;
  try {
    content = JSON.parse(result.content);
  } catch {
    throw new SummaryError(502, "invalid_output", "The interval summary returned invalid JSON. Try again.");
  }
  const validated = WeeklySummaryContent.safeParse(content);
  if (!validated.success || validated.data.sections.some((section) => section.items.some((item) => item.sourceIds.some((id) => !ids.has(id))))) {
    throw new SummaryError(502, "invalid_output", "The interval summary failed source validation. Try again.");
  }
  return validated.data.sections.map((section) => section.kind === "activity_completion"
    ? { ...section, items: [] } : section);
}

export async function generateWeeklySummary(input: unknown, config: DeepSeekConfig, request: typeof fetch = fetch): Promise<WeeklySummarySuggestion> {
  const parsed = WeeklySummarySources.safeParse(input);
  if (!parsed.success) {
    throw new SummaryError(400, "invalid_input", "Check the session dates and selected interval content (maximum 20,000 characters).");
  }
  const sources = parsed.data;
  const safeSections = await requestWeeklySections({
    period: sources.period,
    tasks: sources.tasks.map((task) => ({
      sourceId: `task:${task.id}`,
      title: task.title,
      completion: task.completionStatus ?? (task.completed ? "marked_complete" : "not_marked_complete"),
      ...(task.completionNote !== undefined ? { patientReportedNote: task.completionNote } : {}),
      answers: task.answers.filter((answer) => answer.text.trim()).map((answer) => ({
        sourceId: `answer:${task.id}:${answer.questionId}`, question: answer.question, text: answer.text,
      })),
    })),
    personalMessage: { sourceId: "personal-message", text: sources.personalMessage },
  }, weeklySourceIds(sources), config, request);
  const hasV01Sections = safeSections.some((section) => reportSectionOrder.some((kind) => kind === section.kind));
  const sections = hasV01Sections
    ? reportSectionOrder.map((kind) => safeSections.find((section) => section.kind === kind) ?? { kind, items: [] })
    : [...safeSections, { kind: "activity_completion" as const, items: [] }];
  return {
    sourceDraftVersion: sources.sourceDraftVersion,
    period: sources.period,
    taskProgress: weeklyTaskProgress(sources.tasks),
    sections: sections,
  };
}
