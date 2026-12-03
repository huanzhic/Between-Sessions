import "dotenv/config";
import { createApiServer } from "./server.js";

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
const { demoWindowPolicy } = await import("./policy/send-policy.js");

// The AI summary stays off until a key is configured; manual writing always works.
// DeepSeek has no BAA, so fictional data only (docs/research/baa-tech-stack.md).
let summaryProvider;
if (process.env.DEEPSEEK_API_KEY) {
  const { createDeepSeekSummaryProvider } = await import("./summaries/deepseek.js");
  summaryProvider = createDeepSeekSummaryProvider({
    apiKey: process.env.DEEPSEEK_API_KEY,
    model: process.env.AI_SUMMARY_MODEL || undefined,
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
  allowedOrigins: [process.env.WEB_ORIGIN!],
});

server.listen(port, () => {
  console.log(`API listening on port ${port}`);
});