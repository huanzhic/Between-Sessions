import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const config = JSON.parse(readFileSync(path.join(root, ".local/connections/config.json"), "utf8"));
const env = { ...process.env, RUN_DB_TESTS: "1", DATABASE_URL: `postgresql://between_sessions:${config.databasePassword}@127.0.0.1:${config.databasePort}/between_sessions_connections` };
const result = spawnSync(process.execPath, ["--import", "tsx", "--test",
  "apps/api/src/invitations/repository.integration.test.ts",
  "apps/api/src/drafts/repository.integration.test.ts",
  "apps/api/src/workflow.integration.test.ts",
], { cwd: root, env, windowsHide: true, stdio: "inherit" });
process.exitCode = result.status ?? 1;
