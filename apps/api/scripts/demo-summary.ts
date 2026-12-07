import { summaryPromptV01Demo } from "@between-sessions/contracts";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { getDeepSeekConfig } from "../src/llm/deepseek.js";
import { generateWeeklySummary } from "../src/llm/weekly-summary.js";

try {
  const localFile = fileURLToPath(new URL("../../../.env.local", import.meta.url));
  if (existsSync(localFile)) loadEnvFile(localFile);
  console.log("Generating a treatment-interval summary from fictional tasks and a personal message (API charges may apply)...");
  const result = await generateWeeklySummary(summaryPromptV01Demo, getDeepSeekConfig(process.env));
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Summary demo failed.");
  process.exitCode = 1;
}
