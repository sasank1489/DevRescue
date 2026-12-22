import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 110_000,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:43920",
    channel: process.env.DEVRESCUE_BROWSER_CHANNEL || "msedge",
    viewport: { width: 1440, height: 920 },
    launchOptions: { args: ["--renderer-process-limit=1"] },
  },
  webServer: {
    command: "npm run start -w @devrescue/web -- --port 43920",
    url: "http://127.0.0.1:43920",
    reuseExistingServer: false,
    timeout: 45_000,
    env: {
      NEXT_TELEMETRY_DISABLED: "1",
      DEVRESCUE_WEB_API_PORT: "43921",
    },
  },
});
