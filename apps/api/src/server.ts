import express from "express";
import { createServer } from "node:http";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { currentUser, noStore, requestId, requireUser } from "./auth/middleware.js";
import { noSession, type SessionResolver } from "./auth/session.js";
import { sendError } from "./http/errors.js";
import { createDraftRoutes } from "./drafts/routes.js";
import type { createDraftRepository } from "./drafts/repository.js";
import { createAppointmentRoutes } from "./appointments/routes.js";
import type { AppointmentRepository } from "./appointments/repository.js";
import { createActivityRoutes } from "./activities/routes.js";
import type { ActivityRepository } from "./activities/repository.js";
import { createClientRoutes } from "./clients/routes.js";
import type { ClientRepository } from "./clients/repository.js";
import { createLetterRoutes } from "./letters/routes.js";
import type { LetterRepository } from "./letters/repository.js";
import { createSummaryRoutes } from "./summaries/routes.js";
import type { SummaryRepository } from "./summaries/repository.js";
import type { SummaryProvider } from "./summaries/provider.js";
import { createInvitationRoutes } from "./invitations/routes.js";
import type { InvitationRepository } from "./invitations/repository.js";
import { createPartnerRoutes, type PartnerWorkflow } from "./partner-workflow/routes.js";
import { handleDemoSummary, type DemoSummaryGenerator } from "./routes/demo-summary.js";

// Optional repositories let the database-free health server and isolated route tests start.
export type ApiServerOptions = {
  resolveSession?: SessionResolver;
  draftRepository?: ReturnType<typeof createDraftRepository>;
  appointmentRepository?: AppointmentRepository;
  activityRepository?: ActivityRepository;
  clientRepository?: ClientRepository;
  letterRepository?: LetterRepository;
  summaryRepository?: SummaryRepository;
  // Absent when no model provider is configured; the summary route then reports unavailable.
  summaryProvider?: SummaryProvider;
  invitationRepository?: InvitationRepository;
  partnerWorkflow?: PartnerWorkflow;
  demoSummary?: DemoSummaryGenerator;
  allowedOrigins?: string[];
};

export function createApiServer(
  authHandler: RequestHandler,
  {
    resolveSession = noSession,
    draftRepository,
    appointmentRepository,
    activityRepository,
    clientRepository,
    letterRepository,
    summaryRepository,
    summaryProvider,
    invitationRepository,
    partnerWorkflow,
    demoSummary,
    allowedOrigins = [],
  }: ApiServerOptions = {},
) {
  const app = express();

  app.use(requestId());

  // Registered before the Better Auth catch-all so the contract's minimal SessionView wins.
  app.get("/auth/session", noStore(), requireUser(resolveSession), (_req, res) => {
    res.json({ user: currentUser(res) });
  });

  app.all("/auth/*path", authHandler);
  if (demoSummary) {
    app.all("/demo/ai-summary", (req, res) => handleDemoSummary(req, res, demoSummary));
  }

  const parseJson = express.json();

  app.use((req, res, next) => {
    if (
      draftRepository &&
      req.method === "PUT" &&
      /^\/activities\/[^/]+\/reflection\/?$/i.test(req.path)
    ) {
      return next();
    }

    parseJson(req, res, next);
  });

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  if (draftRepository) {
    app.use(
      createDraftRoutes(
        draftRepository,
        resolveSession,
        allowedOrigins,
      ),
    );
  }

  if (appointmentRepository) {
    app.use(createAppointmentRoutes(appointmentRepository, resolveSession, allowedOrigins));
  }
  if (activityRepository) {
    app.use(createActivityRoutes(activityRepository, resolveSession, allowedOrigins));
  }
  if (clientRepository) {
    app.use(createClientRoutes(clientRepository, resolveSession));
  }
  if (letterRepository) {
    app.use(createLetterRoutes(letterRepository, resolveSession, allowedOrigins));
  }
  if (summaryRepository) {
    app.use(
      createSummaryRoutes(summaryRepository, summaryProvider, resolveSession, allowedOrigins),
    );
  }
  if (invitationRepository) {
    app.use(createInvitationRoutes(invitationRepository, resolveSession, allowedOrigins));
  }
  if (partnerWorkflow) {
    app.use("/workflow", createPartnerRoutes(partnerWorkflow, resolveSession, allowedOrigins));
  }

  app.use((_req, res) => {
    sendError(res, 404, "not-found", "The requested resource was not found.");
  });

  // Body-parsing errors (bad JSON, too large) carry a safe 4xx status with expose: true.
  // Their messages are not reused, so request content is never echoed back.
  const onError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }
    const status = err?.expose && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 413) return sendError(res, 413, "too-large", "The request is too large.");
    if (status !== 500)
      return sendError(res, status, "bad-request", "The request could not be read. Please check it and try again.");
    sendError(res, 500, "internal", "Something went wrong. Please try again.");
  };

  app.use(onError);

  return createServer(app);
}
