import { createHttpServer } from "./app.js";
import { createHouseholdStore, resolveLocalDataFile } from "./storage.js";

const port = Number(process.env.SCENEMATE_MCP_PORT ?? process.env.PORT ?? 3001);
const household = createHouseholdStore();
const server = createHttpServer(household);

console.log(`SceneMate server working directory: ${process.cwd()}`);
if ((process.env.SCENEMATE_STORAGE ?? "local") === "local") {
  console.log(`SceneMate local household state: ${resolveLocalDataFile()}`);
}

server.listen(port, "127.0.0.1", () => {
  console.log(`SceneMate MCP server listening on http://127.0.0.1:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close((error) => {
      household.close();
      if (error) {
        console.error("Failed to close SceneMate server:", error);
        process.exitCode = 1;
      }
    });
  });
}
