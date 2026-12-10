import { readFileSync } from "node:fs";
import path from "node:path";
import { auth } from "../src/lib/auth.js";
import { prisma } from "../src/lib/prisma.js";

const local = process.env.CONNECTIONS_LOCAL_DIR;
if (!local || !process.env.DATABASE_URL) {
  throw new Error("This seed command only supports the named local fictional database.");
}
const { accountPassword, databasePort } = JSON.parse(readFileSync(path.join(local, "config.json"), "utf8"));
const database = new URL(process.env.DATABASE_URL);
if (database.hostname !== "127.0.0.1" || database.port !== String(databasePort) ||
    database.username !== "between_sessions" || database.pathname !== "/between_sessions_connections") {
  throw new Error("This seed command only supports the named local fictional database.");
}
const users = [
  ["therapist", "Dr. Avery Lee", "therapist"], ["client", "Taylor Test", "client"],
  ["therapist.e2e", "Dr. Test", "therapist"], ["client.e2e", "Test Client", "client"],
  ["therapist.other.e2e", "Other Test Therapist", "therapist"], ["client.other.e2e", "Other Test Client", "client"],
] as const;
try {
  for (const [prefix, name, role] of users) {
    const email = `${prefix}@between-sessions.example`;
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!existing) {
      await auth.api.signUpEmail({ body: { email, password: accountPassword, name } });
      await prisma.user.update({ where: { email }, data: { role, emailVerified: true } });
    }
  }
  console.log("Fictional local accounts ready; existing passwords and connections preserved.");
} finally { await prisma.$disconnect(); }
