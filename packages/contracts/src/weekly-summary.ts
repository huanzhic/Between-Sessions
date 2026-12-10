import { z } from "zod";
import { Id, Version } from "./common.js";

const Period = z.strictObject({
  previousSession: z.iso.date(),
  nextSession: z.iso.date(),
}).refine((period) => period.previousSession < period.nextSession, {
  message: "Next session must be after the previous session",
});

export const ActivityCompletionStatus = z.enum(["completed", "partially_completed", "not_completed", "not_marked_complete"]);
const completionFields = {
  completionStatus: ActivityCompletionStatus.optional(),
  completionNote: z.string().max(1_000).optional(),
};

function consistentCompletion(task: { completed: boolean; completionStatus?: string }): boolean {
  return task.completionStatus === undefined || task.completed === (task.completionStatus === "completed");
}

export const summarySectionTitles = {
  main_concerns: "Main Concerns",
  activity_completion: "Activity Completion",
  emotional_state: "Emotional State",
  barriers_and_coping: "Barriers & Coping Strategies",
  motivation_and_behavior_change: "Motivation & Behavior Change",
  small_goals_for_next_week: "Small Goals for Next Week",
  interval_overview: "Interval Overview",
  personal_expression: "Personal Expression",
  topic_for_next_session: "Topics for Next Session",
} as const;

export const WeeklySummarySources = z.strictObject({
  kind: z.literal("treatment_interval"),
  sourceDraftVersion: Version,
  period: Period,
  tasks: z.array(z.strictObject({
    id: Id,
    title: z.string().trim().min(1).max(500),
    completed: z.boolean(),
    ...completionFields,
    answers: z.array(z.strictObject({
      questionId: Id,
      question: z.string().trim().min(1).max(500),
      text: z.string().max(10_000),
    })).max(10).refine((answers) => new Set(answers.map((answer) => answer.questionId)).size === answers.length),
  }).refine(consistentCompletion, { message: "Completion status conflicts with completed flag" }))
    .max(100).refine((tasks) => new Set(tasks.map((task) => task.id)).size === tasks.length),
  personalMessage: z.string().max(10_000),
}).refine((input) => input.tasks.length > 0 || input.personalMessage.trim().length > 0, {
  message: "Include tasks or your own message",
}).refine((input) => input.personalMessage.length + input.tasks.reduce((total, task) =>
  total + task.title.length + (task.completionNote?.length ?? 0) + task.answers.reduce((sum, answer) => sum + answer.question.length + answer.text.length, 0), 0) <= 20_000, {
  message: "The selected interval content exceeds 20,000 characters",
});

export const WeeklySummaryContent = z.strictObject({
  sections: z.array(z.strictObject({
    kind: z.enum(["main_concerns", "activity_completion", "emotional_state", "barriers_and_coping",
      "motivation_and_behavior_change", "small_goals_for_next_week", "interval_overview", "personal_expression", "topic_for_next_session"]),
    items: z.array(z.strictObject({
      text: z.string().trim().min(1).max(1_000),
      sourceIds: z.array(z.string().min(1).max(512)).min(1).max(100)
        .refine((ids) => new Set(ids).size === ids.length),
    })).max(10),
  })).max(6),
}).refine(({ sections }) => new Set(sections.map((section) => section.kind)).size === sections.length)
  .refine(({ sections }) => sections.flatMap((section) => section.items)
    .reduce((total, item) => total + item.text.length, 0) <= 5_000);

export const WeeklySummarySuggestion = z.strictObject({
  sourceDraftVersion: Version,
  period: Period,
  taskProgress: z.array(z.strictObject({ id: Id, title: z.string().min(1).max(500), completed: z.boolean(), ...completionFields })
    .refine(consistentCompletion)).max(100),
  sections: WeeklySummaryContent.shape.sections,
}).refine((result) => WeeklySummaryContent.safeParse({ sections: result.sections }).success);

export function weeklySourceIds(input: WeeklySummarySources): Set<string> {
  const ids = new Set<string>();
  for (const task of input.tasks) {
    ids.add(`task:${task.id}`);
    for (const answer of task.answers) {
      if (answer.text.trim()) ids.add(`answer:${task.id}:${answer.questionId}`);
    }
  }
  if (input.personalMessage.trim()) ids.add("personal-message");
  return ids;
}

export type WeeklySummarySources = z.infer<typeof WeeklySummarySources>;
export type WeeklySummarySuggestion = z.infer<typeof WeeklySummarySuggestion>;

export function weeklyTaskProgress(tasks: WeeklySummarySources["tasks"]): WeeklySummarySuggestion["taskProgress"] {
  return tasks.map(({ id, title, completed, completionStatus, completionNote }) => ({
    id, title, completed,
    ...(completionStatus !== undefined ? { completionStatus } : {}),
    ...(completionNote !== undefined ? { completionNote } : {}),
  }));
}

export function activityCompletionLabel(task: { completed: boolean; completionStatus?: z.infer<typeof ActivityCompletionStatus> }): string {
  if (!task.completionStatus) return task.completed ? "marked complete" : "not marked complete";
  const labels = { completed: "completed", partially_completed: "partially completed", not_completed: "not completed", not_marked_complete: "not marked complete" };
  return labels[task.completionStatus];
}
