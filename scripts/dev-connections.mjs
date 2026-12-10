import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import net from "node:net";

const root = fileURLToPath(new URL("../", import.meta.url));
const local = path.join(root, ".local", "connections");
mkdirSync(local, { recursive: true });
const configFile = path.join(local, "config.json");
const config = existsSync(configFile) ? JSON.parse(readFileSync(configFile, "utf8")) : {
  databasePassword: randomBytes(24).toString("hex"), authSecret: randomBytes(32).toString("hex"),
  accountPassword: `Local-${randomBytes(9).toString("hex")}!`, databasePort: 55432, apiPort: 3000, webPort: 55174,
};
if (!existsSync(configFile)) writeFileSync(configFile, JSON.stringify(config, null, 2), { mode: 0o600 });
const candidates = [process.env.POSTGRES_BIN,
  process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "codex-pr33-postgres", "pgsql", "bin"),
  ...[18, 17, 16].map((version) => `C:/Program Files/PostgreSQL/${version}/bin`),
].filter(Boolean);
const pgBin = candidates.find((candidate) => existsSync(path.join(candidate, process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl")));
if (!pgBin) throw new Error("PostgreSQL binaries not found. Set POSTGRES_BIN to the installed PostgreSQL bin directory.");
const pgExe = (name) => path.join(pgBin, name + (process.platform === "win32" ? ".exe" : ""));
const databaseDir = path.join(local, "postgres");
const databaseUrl = `postgresql://between_sessions:${config.databasePassword}@127.0.0.1:${config.databasePort}/between_sessions_connections`;
const therapistUrl = `http://127.0.0.1:${config.webPort}`;
const clientUrl = `http://localhost:${config.webPort}`;
const env = { ...process.env, DATABASE_URL: databaseUrl, BETTER_AUTH_SECRET: config.authSecret,
  BETTER_AUTH_URL: therapistUrl, WEB_ORIGIN: therapistUrl, WEB_ORIGINS: `${therapistUrl},${clientUrl}`, PORT: String(config.apiPort),
  PGPASSWORD: config.databasePassword, CONNECTIONS_LOCAL_DIR: local, CONNECTIONS_API_PORT: String(config.apiPort),
};
function run(command, args, cwd = root, quiet = false) {
  // pg_ctl starts a persistent child on Windows; it must not inherit capture pipes.
  const stdio = path.basename(command).startsWith("pg_ctl") ? "ignore" : quiet ? "pipe" : "inherit";
  const result = spawnSync(command, args, { cwd, env, windowsHide: true, encoding: "utf8", stdio });
  if (result.status !== 0) throw new Error(`Local setup step failed: ${path.basename(command)} ${args[0] ?? ""}. Check the preceding output.`);
  return result.stdout?.trim();
}
function pgRunning() { return spawnSync(pgExe("pg_ctl"), ["status", "-D", databaseDir], { env, windowsHide: true, stdio: "ignore" }).status === 0; }
function stopDatabase() { if (pgRunning()) run(pgExe("pg_ctl"), ["stop", "-D", databaseDir, "-m", "fast", "-w"], root, true); }
if (process.argv[2] === "stop") { stopDatabase(); console.log("Local PostgreSQL stopped. Data preserved."); process.exit(0); }
async function assertPortAvailable(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", () => reject(new Error(`Port ${port} is already in use. Stop the existing local service before starting dev:local.`)));
    server.listen(port, "127.0.0.1", () => server.close(resolve));
  });
}
if (process.argv[2] !== "setup") { await assertPortAvailable(config.apiPort); await assertPortAvailable(config.webPort); }
if (!existsSync(path.join(databaseDir, "PG_VERSION"))) {
  const passwordFile = path.join(local, "postgres-password.txt");
  writeFileSync(passwordFile, config.databasePassword, { mode: 0o600 });
  run(pgExe("initdb"), ["-D", databaseDir, "-U", "between_sessions", "-A", "scram-sha-256", "--pwfile", passwordFile, "--encoding", "UTF8", "--locale", "C"], root, true);
}
if (!pgRunning()) {
  // The launcher and its clients use TCP. Avoid the system Unix socket directory on Linux runners.
  const serverOptions = `-h 127.0.0.1 -p ${config.databasePort}${process.platform === "win32" ? "" : " -c unix_socket_directories="}`;
  run(pgExe("pg_ctl"), ["start", "-D", databaseDir, "-l", path.join(local, "postgres.log"), "-o", serverOptions, "-w"], root, true);
}
const dbArgs = ["-h", "127.0.0.1", "-p", String(config.databasePort), "-U", "between_sessions"];
const exists = run(pgExe("psql"), [...dbArgs, "-d", "postgres", "-tAc", "SELECT 1 FROM pg_database WHERE datname='between_sessions_connections'"], root, true);
if (exists !== "1") run(pgExe("createdb"), [...dbArgs, "between_sessions_connections"], root, true);
run(process.execPath, [path.join(root, "node_modules/typescript/bin/tsc"), "-p", "packages/contracts/tsconfig.build.json"]);
const prisma = path.join(root, "node_modules/prisma/build/index.js");
run(process.execPath, [prisma, "generate"], path.join(root, "apps/api"));
run(process.execPath, [prisma, "migrate", "deploy"], path.join(root, "apps/api"));
run(process.execPath, ["--import", "tsx", "apps/api/scripts/seed-connections.ts"]);
writeFileSync(path.join(local, "ACCOUNTS.md"), `# Local fictional test accounts\n\nTherapist: ${therapistUrl}/#/therapist/clients\n\nEmail: therapist@between-sessions.example\n\nClient: ${clientUrl}/#/client\n\nEmail: client@between-sessions.example\n\nPassword for both local accounts: ${config.accountPassword}\n\nUse the two different hostnames to keep cookies separate in the same browser. Additional tabs using the same hostname share a login. Reloading or restarting dev:local preserves the database and connections. No production accounts or email delivery are involved.\n`, { mode: 0o600 });
console.log(`Local accounts: ${path.join(local, "ACCOUNTS.md")}`);
if (process.argv[2] === "setup") { console.log("Database ready. No data was reset."); process.exit(0); }
const children = [
  spawn(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "watch", "apps/api/src/index.ts"], { cwd: root, env, stdio: "inherit", windowsHide: true }),
  spawn(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", String(config.webPort), "--strictPort"], { cwd: path.join(root, "apps/web"), env, stdio: "inherit", windowsHide: true }),
];
let closing = false;
function close() {
  if (closing) return;
  closing = true;
  for (const child of children) {
    if (!child.pid) continue;
    if (process.platform === "win32") spawnSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    else child.kill("SIGTERM");
  }
  stopDatabase();
}
process.once("SIGINT", () => { close(); process.exit(0); });
process.once("SIGTERM", () => { close(); process.exit(0); });
process.once("exit", close);
for (const child of children) child.once("exit", (code) => { if (!closing) { close(); process.exit(code ?? 1); } });
console.log(`Therapist: ${therapistUrl}/#/therapist/clients\nClient: ${clientUrl}/#/client\nCtrl+C stops services and preserves data.`);
