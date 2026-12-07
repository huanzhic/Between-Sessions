import { z } from "zod";
import { Instant, PersonRef } from "./common.js";
import { summarySectionTitles } from "./weekly-summary.js";

export const clientTaskLimit = 50;
export const reportBodyLimit = 12_000;
export const reportNoteLimit = 3_000;
export const reportSectionOrder = [
  "main_concerns", "activity_completion", "emotional_state", "barriers_and_coping",
  "motivation_and_behavior_change", "small_goals_for_next_week",
] as const;
export const sharedReportSectionOrder = reportSectionOrder.filter((section) => section !== "activity_completion");
export const SharedReportSections = z.strictObject({
  main_concerns: z.string(),
  emotional_state: z.string(),
  barriers_and_coping: z.string(),
  motivation_and_behavior_change: z.string(),
  small_goals_for_next_week: z.string(),
});
export type SharedReportSections = z.infer<typeof SharedReportSections>;
export const emptySharedReportSections: SharedReportSections = {
  main_concerns: "", emotional_state: "",
  barriers_and_coping: "", motivation_and_behavior_change: "", small_goals_for_next_week: "",
};

export const TaskCategory = z.enum(["Movement", "Reflection", "Mindfulness", "Routine", "Other"]);
export const TaskFields = z.strictObject({
  title: z.string().trim().min(1).max(100),
  category: TaskCategory,
  instructions: z.string().trim().max(500),
});
export const TaskTemplateView = TaskFields.extend({ id: z.uuid() });
export type TaskTemplateView = z.infer<typeof TaskTemplateView>;
export const AssignedTaskView = TaskTemplateView.extend({ assignedAt: Instant });
export const taskCheckInQuestions = {
  feeling: {
    label: "How do you feel?",
    options: [
      { value: "better", label: "Better" },
      { value: "same", label: "About the same" },
      { value: "worse", label: "Worse" },
      { value: "unsure", label: "Not sure" },
    ],
  },
  helpfulness: {
    label: "Was this task helpful?",
    options: [
      { value: "very", label: "Very helpful" },
      { value: "somewhat", label: "Somewhat helpful" },
      { value: "not_helpful", label: "Not helpful" },
      { value: "unsure", label: "Not sure" },
    ],
  },
} as const;
export const TaskCheckIn = z.strictObject({
  feeling: z.enum(taskCheckInQuestions.feeling.options.map(({ value }) => value)).optional(),
  helpfulness: z.enum(taskCheckInQuestions.helpfulness.options.map(({ value }) => value)).optional(),
}).refine((answers) => !!(answers.feeling || answers.helpfulness));
export type TaskCheckIn = z.infer<typeof TaskCheckIn>;
export const taskCheckInLabels = { feeling: "Feeling", helpfulness: "Helpfulness" } as const;
export function taskCheckInLabel(key: keyof TaskCheckIn, value: string | undefined) {
  return taskCheckInQuestions[key].options.find((option) => option.value === value)?.label;
}
export const taskCompletionLabel = (completed: boolean) => completed ? "Completed" : "Not marked complete";

const ReportActivityResponse = z.strictObject({
  questionId: z.string().min(1).max(100), label: z.string().min(1).max(100), answer: z.string().min(1).max(200),
});
export const ReportActivity = z.strictObject({
  id: z.uuid(), title: TaskFields.shape.title, completed: z.boolean(), responses: z.array(ReportActivityResponse).max(12),
});
export type ReportActivity = z.infer<typeof ReportActivity>;
export const ClientTaskView = AssignedTaskView.extend(ReportActivity.pick({ completed: true, responses: true }).shape);
export const reportActivitySummaryTitle = "AI task summary";
export const TaskReportSections = SharedReportSections.extend({
  activities: z.array(ReportActivity).max(clientTaskLimit), activitySummary: z.string().trim().min(1).max(1000).optional(),
});
export type TaskReportSections = z.infer<typeof TaskReportSections>;
export const ReportSections = z.union([TaskReportSections, SharedReportSections, SharedReportSections.extend({ activity_completion: z.string() })]);
export type ReportSections = z.infer<typeof ReportSections>;
export type ShareableReportSections = TaskReportSections | SharedReportSections;

export function reportActivityDetails(activity: ReportActivity): string[] {
  return activity.responses.map(({ label, answer }) => `${label}: ${answer}`);
}

export function reportText(sections: ShareableReportSections): string {
  let activityText: string | undefined;
  if ("activities" in sections) {
    activityText = sections.activities.map((activity) => [
      `- ${activity.title}: ${taskCompletionLabel(activity.completed)}`, ...reportActivityDetails(activity),
    ].join(" · ")).join("\n") || "No tasks assigned.";
    if (sections.activitySummary) activityText = `${reportActivitySummaryTitle}\n${sections.activitySummary}\n\n${activityText}`;
  }
  const order = activityText === undefined ? sharedReportSectionOrder : reportSectionOrder;
  return order.map((key) => {
    const text = key === "activity_completion" ? activityText : sections[key] || "Not reported.";
    return `${summarySectionTitles[key]}\n${text}`;
  }).join("\n\n");
}

export const hasReportContent = (sections: ShareableReportSections) =>
  ("activities" in sections && sections.activities.length > 0) || sharedReportSectionOrder.some((key) => !!sections[key].trim());
export const TaskCompletionInput = z.discriminatedUnion("completed", [
  z.strictObject({ completed: z.literal(true), checkIn: TaskCheckIn.optional() }),
  z.strictObject({ completed: z.literal(false) }),
]);
export type TaskCompletionInput = z.infer<typeof TaskCompletionInput>;
export const SharedReportView = z.strictObject({
  id: z.uuid(), client: PersonRef, body: z.string(), sentAt: Instant, sections: ReportSections.optional(),
});
export type SharedReportView = z.infer<typeof SharedReportView>;
export const SentReportPreview = z.strictObject({
  id: z.uuid(), therapist: PersonRef, sentAt: Instant,
});
export const SentReportView = SentReportPreview.extend({ body: z.string(), sections: ReportSections.optional() });
export const ClientOverviewView = z.strictObject({
  taskGroups: z.array(z.strictObject({ therapist: PersonRef, remaining: z.number().int().nonnegative() })),
  latestReport: SentReportPreview.nullable(),
});
export const ClientProfileView = z.strictObject({
  client: PersonRef, tasks: z.array(AssignedTaskView), reports: z.array(SharedReportView),
});
export const ClientWorkspaceView = z.strictObject({
  therapist: PersonRef, tasks: z.array(ClientTaskView), aiAvailable: z.boolean(), voiceAvailable: z.boolean().default(false),
});
export const TaskAssignmentInput = z.union([
  z.strictObject({ id: z.uuid(), templateId: z.uuid() }),
  z.strictObject({ id: z.uuid(), preset: TaskFields }),
]);
export const ReportSourcesInput = z.strictObject({
  note: z.string().max(reportNoteLimit),
});
export const ReportDraftView = z.strictObject({ body: z.string().min(1).max(reportBodyLimit), sections: TaskReportSections });
export type ReportDraftView = z.infer<typeof ReportDraftView>;
export const SendReportInput = z.strictObject({
  id: z.uuid(), body: ReportDraftView.shape.body.refine((body) => !!body.trim()), sections: z.union([TaskReportSections, SharedReportSections]).optional(),
}).refine(({ body, sections }) => !sections || (
  hasReportContent(sections) && reportText(sections) === body
));
