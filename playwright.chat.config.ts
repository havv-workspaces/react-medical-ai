import { defineConfig, devices } from "@playwright/test";

// The chat against the four Workers (fake model, fake retrieval). Needs network: Turnstile's test keys.
const PORT = 8817;

export default defineConfig({
  testDir: "e2e",
  testMatch: "chat.spec.ts",
  // one visitor address, so one test at a time
  workers: 1,
  reporter: [["list"]],
  timeout: 90_000,
  expect: { timeout: 30_000 },
  outputDir: "test-results/playwright-chat",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  webServer: {
    command: "node scripts/chat-stack.mjs",
    url: `http://localhost:${PORT}/api/config`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [{ name: "edge", use: { ...devices["Desktop Chrome"], channel: "msedge", viewport: { width: 1440, height: 900 } } }],
});
