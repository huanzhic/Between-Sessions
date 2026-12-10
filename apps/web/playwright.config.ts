import { defineConfig } from "@playwright/test";
const preview = process.env.PLAYWRIGHT_BASE_URL;
export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: preview ?? "http://127.0.0.1:55174", browserName: "chromium" },
  webServer: preview ? undefined : {
    command: "node ../../scripts/dev-connections.mjs",
    url: "http://127.0.0.1:55174/api/health",
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
  },
});
