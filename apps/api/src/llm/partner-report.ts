import { emptySharedReportSections, sharedReportSectionOrder, type ReportActivity } from "@between-sessions/contracts";
import type { DeepSeekConfig } from "./deepseek.js";
import { requestWeeklySections } from "./weekly-summary.js";

export async function generatePartnerReport(
  note: string, activities: ReportActivity[], config: DeepSeekConfig,
  request: typeof fetch = fetch,
) {
  const sections = { ...emptySharedReportSections };
  const tasks = activities.map(({ title, completed, responses }, taskIndex) => ({
    sourceId: `task:${taskIndex + 1}`, title, completion: completed ? "marked_complete" : "not_marked_complete",
    answers: responses.map(({ label, answer }, answerIndex) => ({ sourceId: `answer:${taskIndex + 1}:${answerIndex + 1}`, label, answer })),
  }));
  const personalMessage = note ? { sourceId: "personal-message", text: note } : undefined;
  const taskIds = new Set(tasks.flatMap(({ sourceId, answers }) => [sourceId, ...answers.map((answer) => answer.sourceId)]));
  const suggestions = await requestWeeklySections(
    { personalMessage, tasks },
    new Set(personalMessage ? [...taskIds, personalMessage.sourceId] : taskIds), config, request,
    "\nFor this check-in, replace the activity_completion section in your JSON with interval_overview. The app renders activity_completion directly from recorded tasks. Keep the same six-section limit. In interval_overview, give one short, source-cited task summary when task records are supplied. Connect factual completion patterns with the client's stated feelings or helpfulness when recorded. Use 'not marked complete' for unmarked tasks. Do not infer reasons, outcomes, readiness, or effectiveness from a missing answer or completion status. Do not invent dates. Preserve stated meal patterns and small habits, including their reported frequency. Use the client's own words about readiness and include only explicitly chosen goals for next week.",
  );
  for (const key of sharedReportSectionOrder) {
    const suggestion = suggestions.find((section) => section.kind === key);
    if (suggestion) sections[key] = suggestion.items.map((item) => item.text).join("\n\n");
  }
  const activitySummary = suggestions.find((section) => section.kind === "interval_overview")?.items
    .find((item) => item.sourceIds.some((id) => taskIds.has(id)))?.text;
  return { ...sections, activitySummary };
}
