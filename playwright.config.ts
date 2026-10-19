import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const stateFile = join(tmpdir(), `scene-mate-playwright-${randomUUID()}.json`);
process.env.SCENEMATE_TEST_STATE_FILE = stateFile;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:5173/health",
    reuseExistingServer: false,
    timeout: 120_000,
    env: { SCENEMATE_DATA_FILE: stateFile },
  },
});
