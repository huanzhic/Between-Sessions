import "dotenv/config";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createApiServer } from "./server.js";
import { getDeepSeekConfig } from "./llm/deepseek.js";
import { generatePartnerReport } from "./llm/partner-report.js";
import { generateSummary } from "./llm/summary.js";
import { generateWeeklySummary } from "./llm/weekly-summary.js";
import { createWhisperTranscriber } from "./speech/whisper.js";

for (const name of ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "WEB_ORIGIN"]) {
  if (!process.env[name]) {
    throw new Error(`${name} is not configured`);
  }
}

const { auth } = await import("./lib/auth.js");
const { toNodeHandler } = await import("better-auth/node");
const { betterAuthResolver } = await import("./auth/session.js");

const port = Number(process.env.PORT ?? 3000);
const { prisma } = await import("./lib/prisma.js");
const { createDraftRepository } = await import(
  "./drafts/repository.js"
);
const { createAppointmentRepository } = await import("./appointments/repository.js");
const { createActivityRepository } = await import("./activities/repository.js");
const { createClientRepository } = await import("./clients/repository.js");
const { createLetterRepository } = await import("./letters/repository.js");
const { createSummaryRepository } = await import("./summaries/repository.js");
const { createInvitationRepository } = await import("./invitations/repository.js");
const { demoWindowPolicy } = await import("./policy/send-policy.js");

const localEnvFile = new URL("../../../.env.local", import.meta.url);
const production = process.env.NODE_ENV === "production";
const localEnv = !production && existsSync(localEnvFile) ? parseEnv(readFileSync(localEnvFile, "utf8")) : {};
const aiEnv = { ...localEnv, ...process.env };
const aiConfig = aiEnv.DEEPSEEK_API_KEY?.trim() ? getDeepSeekConfig(aiEnv) : undefined;
const demoEnabled = !production && aiEnv.AI_SUMMARY_DEMO === "true";
const listenOnLoopback = demoEnabled || !!process.env.CONNECTIONS_LOCAL_DIR;
const allowedOrigins = (process.env.WEB_ORIGINS ?? process.env.WEB_ORIGIN!).split(",").map((origin) => origin.trim()).filter(Boolean);
const transcribe = createWhisperTranscriber(fileURLToPath(new URL("../../../.local/speech/", import.meta.url)), aiEnv);

// The AI summary stays off until a key is configured; manual writing always works.
// DeepSeek has no BAA, so fictional data only (docs/research/baa-tech-stack.md).
let summaryProvider;
if (aiConfig) {
  const { createDeepSeekSummaryProvider } = await import("./summaries/deepseek.js");
  summaryProvider = createDeepSeekSummaryProvider({
    apiKey: aiConfig.apiKey,
    model: aiEnv.AI_SUMMARY_MODEL || undefined,
  });
}

const server = createApiServer(toNodeHandler(auth), {
  resolveSession: betterAuthResolver(auth),
  draftRepository: createDraftRepository(prisma),
  appointmentRepository: createAppointmentRepository(prisma),
  activityRepository: createActivityRepository(prisma),
  clientRepository: createClientRepository(prisma),
  letterRepository: createLetterRepository(prisma, { policy: demoWindowPolicy }),
  summaryRepository: createSummaryRepository(prisma),
  summaryProvider,
  invitationRepository: createInvitationRepository(prisma),
  partnerWorkflow: {
    prisma,
    transcribe,
    summarize: aiConfig ? (note, activities) => generatePartnerReport(note, activities, aiConfig) : undefined,
  },
  demoSummary: demoEnabled && aiConfig ? (input) => {
    if (input && typeof input === "object" && "kind" in input && input.kind === "treatment_interval") {
      return generateWeeklySummary(input, aiConfig);
    }
    return generateSummary(input, aiConfig);
  } : undefined,
  allowedOrigins,
});

server.listen(port, listenOnLoopback ? "127.0.0.1" : undefined, () => {
  console.log(`API listening on port ${port}`);
});
