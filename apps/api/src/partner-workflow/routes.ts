import { raw, Router } from "express";
import { z } from "zod";
import {
  Id, ReportSourcesInput, SendReportInput, TaskAssignmentInput, TaskCheckIn, TaskCompletionInput, TaskFields, TaskTemplateView,
  clientTaskLimit, emptySharedReportSections, reportBodyLimit, ReportSections, reportText, taskCheckInQuestions,
  taskCheckInLabel, taskCheckInLabels, voiceWavLimit, type ReportActivity, type TaskReportSections,
} from "@between-sessions/contracts";
import { currentUser, noStore, requireRole, requireUser, sameOriginWrites } from "../auth/middleware.js";
import type { SessionResolver } from "../auth/session.js";
import { Prisma, type PrismaClient } from "../generated/prisma/client.js";
import { sendError } from "../http/errors.js";
import { SummaryError } from "../llm/error.js";
import { VoiceError, voiceWav, type TranscribeVoice } from "../speech/whisper.js";

export type PartnerWorkflow = {
  prisma: PrismaClient;
  summarize?: (note: string, activities: ReportActivity[]) => Promise<Omit<TaskReportSections, "activities">>;
  transcribe?: TranscribeVoice;
};

const active = { status: "active" };
const taskFields = { id: true, title: true, category: true, instructions: true } as const;
const assignmentFields = { ...taskFields, assignedAt: true } as const;
const reportFields = {
  id: true, body: true, sections: true, sentAt: true,
  relationship: { select: { client: { select: { id: true, name: true } } } },
} as const;
const sentFields = {
  id: true, sentAt: true,
  relationship: { select: { therapist: { select: { id: true, name: true } } } },
} as const;
const newestTask = [{ assignedAt: "desc" }, { id: "desc" }] as const;
const newestReport = [{ sentAt: "desc" }, { id: "desc" }] as const;
const reportActivityQuery = {
  select: { id: true, title: true, completed: true, checkIn: true }, orderBy: [...newestTask], take: clientTaskLimit,
} satisfies Prisma.AssignedTaskFindManyArgs;
const person = (user: { id: string; name: string }) => ({ id: user.id, displayName: user.name });
function sentPreview(row: { id: string; sentAt: Date; relationship: { therapist: { id: string; name: string } } }) {
  return { id: row.id, sentAt: row.sentAt, therapist: person(row.relationship.therapist) };
}
function reportView(row: {
  id: string; body: string; sections: unknown; sentAt: Date; relationship: { client: { id: string; name: string } };
}) {
  return { id: row.id, body: row.body, sections: storedSections(row.sections), sentAt: row.sentAt, client: person(row.relationship.client) };
}
const storedSections = (value: unknown) => ReportSections.safeParse(value).data;

function reportResponses(checkIn: unknown): ReportActivity["responses"] {
  const saved = TaskCheckIn.safeParse(checkIn).data;
  return (["feeling", "helpfulness"] as const).flatMap((questionId) => {
    const answer = taskCheckInLabel(questionId, saved?.[questionId]);
    return answer ? [{ questionId, label: taskCheckInLabels[questionId], answer }] : [];
  });
}

function reportActivities(rows: { id: string; title: string; completed: boolean; checkIn: unknown }[]): ReportActivity[] {
  return rows.map(({ id, title, completed, checkIn }) => ({ id, title, completed, responses: reportResponses(checkIn) }));
}

function summarizeCheckIns(activities: ReportActivity[]) {
  const answers = activities.flatMap(({ responses }) => responses);
  function responseCounts(key: keyof TaskCheckIn) {
    return taskCheckInQuestions[key].options.flatMap(({ label }) => {
      const count = answers.filter((response) => response.questionId === key && response.answer === label).length;
      return count ? [`${label} (${count})`] : [];
    }).join(", ");
  }
  const feelings = responseCounts("feeling");
  const helpfulness = responseCounts("helpfulness");
  return {
    emotional_state: feelings ? `Feelings after tasks: ${feelings}.` : "",
    barriers_and_coping: helpfulness ? `Task helpfulness ratings: ${helpfulness}.` : "",
  };
}

export function createPartnerRoutes(
  { prisma, summarize, transcribe }: PartnerWorkflow, resolve: SessionResolver, origins: string[],
) {
  const router = Router();
  router.use(noStore(), requireUser(resolve), sameOriginWrites(origins));
  const therapist = requireRole("therapist");
  const client = requireRole("client");

  router.get("/templates", therapist, async (_req, res) => {
    const items = await prisma.taskTemplate.findMany({
      where: { therapistId: currentUser(res).id }, select: taskFields, orderBy: [{ title: "asc" }, { id: "asc" }],
    });
    res.json(items);
  });
  router.post("/templates", therapist, async (req, res) => {
    const input = TaskTemplateView.safeParse(req.body);
    if (!input.success) return sendError(res, 400, "invalid-template", "Enter a task name and choose a category.");
    const result = await prisma.taskTemplate.createMany({
      data: { ...input.data, therapistId: currentUser(res).id }, skipDuplicates: true,
    });
    if (!result.count) return sendError(res, 409, "template-exists", "This template already exists.");
    res.status(201).json(input.data);
  });
  router.patch("/templates/:id", therapist, async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = TaskFields.safeParse(req.body);
    if (!id.success || !input.success) return sendError(res, 400, "invalid-template", "Check the template fields.");
    const changed = await prisma.taskTemplate.updateMany({
      where: { id: id.data, therapistId: currentUser(res).id }, data: input.data,
    });
    if (!changed.count) return sendError(res, 404, "not-found", "Template unavailable.");
    res.json({ id: id.data, ...input.data });
  });
  router.delete("/templates/:id", therapist, async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) return sendError(res, 400, "invalid-id", "Invalid template ID.");
    const deleted = await prisma.taskTemplate.deleteMany({ where: { id: id.data, therapistId: currentUser(res).id } });
    if (!deleted.count) return sendError(res, 404, "not-found", "Template unavailable.");
    res.status(204).end();
  });

  router.get("/profiles/:clientId", therapist, async (req, res) => {
    const link = await prisma.therapistClient.findFirst({
      where: { ...active, therapistId: currentUser(res).id, clientId: String(req.params.clientId) },
      select: {
        client: { select: { id: true, name: true } },
        assignedTasks: { select: assignmentFields, orderBy: [...newestTask], take: 50 },
        sharedReports: { select: reportFields, orderBy: [...newestReport], take: 50 },
      },
    });
    if (!link) return sendError(res, 404, "not-found", "Client profile unavailable.");
    res.json({ client: person(link.client), tasks: link.assignedTasks, reports: link.sharedReports.map(reportView) });
  });

  router.post("/profiles/:clientId/tasks", therapist, async (req, res) => {
    const input = TaskAssignmentInput.safeParse(req.body);
    const clientId = Id.safeParse(req.params.clientId);
    if (!input.success || !clientId.success) return sendError(res, 400, "invalid-task", "Choose a task to assign.");
    const therapistId = currentUser(res).id;
    const data = input.data;
    const task = await prisma.$transaction(async (tx) => {
      const [link] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM therapist_clients WHERE therapist_id = ${therapistId}
        AND client_id = ${clientId.data} AND status = 'active' FOR UPDATE
      `;
      if (!link) return null;
      const previous = await tx.assignedTask.findFirst({
        where: { id: data.id, therapistClientId: link.id }, select: assignmentFields,
      });
      if (previous) return previous;
      const fields = "templateId" in data
        ? await tx.taskTemplate.findFirst({
          where: { id: data.templateId, therapistId },
          select: { title: true, category: true, instructions: true },
        })
        : data.preset;
      if (!fields) return null;
      const written = await tx.assignedTask.createMany({
        data: { ...fields, id: data.id, therapistClientId: link.id }, skipDuplicates: true,
      });
      if (!written.count) return null;
      return tx.assignedTask.findUniqueOrThrow({ where: { id: data.id }, select: assignmentFields });
    });
    if (!task) return sendError(res, 404, "not-found", "Client or task template unavailable.");
    res.status(201).json(task);
  });

  router.get("/inbox", therapist, async (_req, res) => {
    const reports = await prisma.sharedReport.findMany({
      where: { relationship: { ...active, therapistId: currentUser(res).id } },
      select: reportFields, orderBy: [...newestReport], take: 50,
    });
    res.json(reports.map(reportView));
  });
  router.get("/inbox/:id", therapist, async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const row = id.success && await prisma.sharedReport.findFirst({
      where: { id: id.data, relationship: { ...active, therapistId: currentUser(res).id } }, select: reportFields,
    });
    if (!row) return sendError(res, 404, "not-found", "Report unavailable.");
    res.json(reportView(row));
  });

  router.get("/client-overview", client, async (_req, res) => {
    const clientId = currentUser(res).id;
    const [links, latestReport] = await Promise.all([
      prisma.therapistClient.findMany({
        where: { ...active, clientId },
        orderBy: { createdAt: "asc" },
        select: {
          therapist: { select: { id: true, name: true } },
          assignedTasks: { select: { completed: true }, orderBy: [...newestTask], take: clientTaskLimit },
        },
      }),
      prisma.sharedReport.findFirst({
        where: { relationship: { clientId } }, orderBy: [...newestReport], select: sentFields,
      }),
    ]);
    res.json({
      taskGroups: links.map((link) => ({
        therapist: person(link.therapist),
        remaining: link.assignedTasks.filter((task) => !task.completed).length,
      })),
      latestReport: latestReport ? sentPreview(latestReport) : null,
    });
  });
  router.get("/sent", client, async (_req, res) => {
    const reports = await prisma.sharedReport.findMany({
      where: { relationship: { clientId: currentUser(res).id } },
      select: sentFields, orderBy: [...newestReport], take: 50,
    });
    res.json(reports.map(sentPreview));
  });
  router.get("/sent/:id", client, async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const report = id.success && await prisma.sharedReport.findFirst({
      where: { id: id.data, relationship: { clientId: currentUser(res).id } },
      select: { ...sentFields, body: true, sections: true },
    });
    if (!report) return sendError(res, 404, "not-found", "Report unavailable.");
    res.json({ ...sentPreview(report), body: report.body, sections: storedSections(report.sections) });
  });
  router.get("/client/:therapistId", client, async (req, res) => {
    const link = await prisma.therapistClient.findFirst({
      where: { ...active, clientId: currentUser(res).id, therapistId: String(req.params.therapistId) },
      select: {
        therapist: { select: { id: true, name: true } },
        assignedTasks: { ...reportActivityQuery, select: { ...assignmentFields, completed: true, checkIn: true } },
      },
    });
    if (!link) return sendError(res, 404, "not-found", "Connection unavailable.");
    const tasks = link.assignedTasks.map(({ checkIn, ...task }) => ({ ...task, responses: reportResponses(checkIn) }));
    res.json({ therapist: person(link.therapist), tasks, aiAvailable: !!summarize, voiceAvailable: !!transcribe });
  });
  router.post("/client/:therapistId/transcription", client, raw({ type: "audio/wav", limit: voiceWavLimit, inflate: false }), async (req, res) => {
    const link = await prisma.therapistClient.findFirst({
      where: { ...active, clientId: currentUser(res).id, therapistId: String(req.params.therapistId) },
      select: { id: true },
    });
    if (!link) return sendError(res, 404, "not-found", "Connection unavailable.");
    if (!transcribe) return sendError(res, 503, "voice-unavailable", "Voice transcription is currently unavailable. You can still type your note.");
    if (!voiceWav(req.body)) return sendError(res, 400, "invalid-audio", "Could not read this recording. Try recording again.");
    const cancellation = new AbortController();
    const cancel = () => cancellation.abort();
    res.once("close", cancel);
    if (res.destroyed) cancel();
    try {
      const text = await transcribe(req.body, cancellation.signal);
      if (!cancellation.signal.aborted) res.json({ text });
    } catch (failure) {
      if (cancellation.signal.aborted) return;
      if (!(failure instanceof VoiceError)) throw failure;
      sendError(res, failure.status, failure.code, failure.message);
    } finally { res.off("close", cancel); }
  });
  router.put("/client/tasks/:id", client, async (req, res) => {
    const id = z.uuid().safeParse(req.params.id);
    const input = TaskCompletionInput.safeParse(req.body);
    if (!id.success || !input.success) return sendError(res, 400, "invalid-task", "Check the task status.");
    const completion = input.data;
    const where = { id: id.data, relationship: { ...active, clientId: currentUser(res).id } };
    const result = await prisma.assignedTask.updateMany({
      where: { ...where, completed: !completion.completed },
      data: { completed: completion.completed, checkIn: completion.completed ? completion.checkIn ?? Prisma.DbNull : Prisma.DbNull },
    });
    if (!result.count && !await prisma.assignedTask.findFirst({ where, select: { id: true } })) {
      return sendError(res, 404, "not-found", "Task unavailable.");
    }
    res.status(204).end();
  });
  router.post("/client/:therapistId/summary", client, async (req, res) => {
    const input = ReportSourcesInput.safeParse(req.body);
    if (!input.success) return sendError(res, 400, "invalid-sources", "Check your note and try again.");
    const link = await prisma.therapistClient.findFirst({
      where: { ...active, clientId: currentUser(res).id, therapistId: String(req.params.therapistId) },
      select: { assignedTasks: reportActivityQuery },
    });
    if (!link) return sendError(res, 404, "not-found", "Connection unavailable.");
    const note = input.data.note.trim();
    if (note && !summarize) return sendError(res, 503, "ai-unavailable", "AI drafting from notes is currently unavailable.");
    try {
      const activities = reportActivities(link.assignedTasks);
      const sections: TaskReportSections = { ...emptySharedReportSections, activities };
      if (summarize && (note || activities.length)) {
        try { Object.assign(sections, await summarize(note, activities)); }
        catch (error) { if (note || !(error instanceof SummaryError)) throw error; }
      }
      const checkIns = summarizeCheckIns(activities);
      for (const key of ["emotional_state", "barriers_and_coping"] as const) {
        sections[key] ||= checkIns[key];
      }
      const body = reportText(sections);
      if (body.length > reportBodyLimit) return sendError(res, 502, "summary-too-long", "The AI draft was too long. Shorten your notes and try again.");
      res.json({ body, sections });
    } catch (error) {
      if (!(error instanceof SummaryError)) throw error;
      sendError(res, error.status, error.code, error.message);
    }
  });
  router.post("/client/:therapistId/reports", client, async (req, res) => {
    const input = SendReportInput.safeParse(req.body);
    if (!input.success) return sendError(res, 400, "invalid-report", "Write a report before you send it.");
    const clientId = currentUser(res).id;
    const therapistId = String(req.params.therapistId);
    const result = await prisma.$transaction(async (tx) => {
      const [link] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM therapist_clients WHERE therapist_id = ${therapistId}
        AND client_id = ${clientId} AND status = 'active' FOR UPDATE
      `;
      if (!link) return null;
      const { id, body, sections } = input.data;
      const report = await tx.sharedReport.findFirst({ where: { id, therapistClientId: link.id }, select: reportFields });
      if (report) return report;
      if (sections && "activities" in sections) {
        const assigned = await tx.assignedTask.findMany({ where: { therapistClientId: link.id }, ...reportActivityQuery });
        if (JSON.stringify(reportActivities(assigned)) !== JSON.stringify(sections.activities)) return "stale" as const;
      }
      await tx.sharedReport.createMany({ data: { id, body, sections, therapistClientId: link.id }, skipDuplicates: true });
      return tx.sharedReport.findFirst({ where: { id, therapistClientId: link.id }, select: reportFields });
    });
    if (result === "stale") return sendError(res, 409, "stale-activities", "Task records changed. Go back to notes and regenerate the report.");
    if (!result) return sendError(res, 404, "not-found", "Connection unavailable.");
    const existingSections = storedSections(result.sections);
    if (result.body !== input.data.body || JSON.stringify(existingSections) !== JSON.stringify(input.data.sections)) {
      return sendError(res, 409, "already-sent", "This report was already sent with different text.");
    }
    res.status(201).json(reportView(result));
  });
  return router;
}
