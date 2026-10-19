import { createHttpServer } from "./app.js";

const port = Number(process.env.PORT ?? 3001);
const server = createHttpServer();

server.listen(port, "127.0.0.1", () => {
  console.log(`SceneMate MCP server listening on http://127.0.0.1:${port}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close((error) => {
      if (error) {
        console.error("Failed to close SceneMate server:", error);
        process.exitCode = 1;
      }
    });
  });
}
