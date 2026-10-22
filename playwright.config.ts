import { defineConfig, devices } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

const stateFile = join(tmpdir(), `scene-mate-playwright-${randomUUID()}.json`);
const webPort = Number(process.env.SCENEMATE_WEB_PORT ?? 5174);
const mcpPort = Number(process.env.SCENEMATE_MCP_PORT ?? 3002);
process.env.SCENEMATE_TEST_STATE_FILE = stateFile;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
  },
  webServer: {
    command: "npm run dev",
    url: `http://127.0.0.1:${webPort}/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      SCENEMATE_DATA_FILE: stateFile,
      SCENEMATE_WEB_PORT: String(webPort),
      SCENEMATE_MCP_PORT: String(mcpPort),
    },
  },
});
