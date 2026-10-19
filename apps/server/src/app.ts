import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { HouseholdStore } from "./household.js";
import { createMcpServer } from "./mcp.js";

interface McpSession {
  server: ReturnType<typeof createMcpServer>;
  transport: StreamableHTTPServerTransport;
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  payload: Record<string, unknown>,
): void {
  response.writeHead(statusCode, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

export function createHttpServer(household = new HouseholdStore(
  resolve(process.env.SCENEMATE_DATA_FILE ?? "apps/server/data/household.json"),
)): Server {
  const sessions = new Map<string, McpSession>();

  return createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const requestUrl = new URL(request.url ?? "/", "http://localhost");

    if (requestUrl.pathname === "/health" && request.method === "GET") {
      sendJson(response, 200, {
        status: "ok",
        service: "SceneMate MCP",
        protocolVersion: LATEST_PROTOCOL_VERSION,
      });
      return;
    }

    if (requestUrl.pathname !== "/mcp") {
      sendJson(response, 404, { error: "Not found" });
      return;
    }

    try {
      const requestedSessionId = request.headers["mcp-session-id"];
      const sessionId = Array.isArray(requestedSessionId) ? undefined : requestedSessionId;
      let session = sessionId ? sessions.get(sessionId) : undefined;

      if (sessionId && !session) {
        sendJson(response, 404, { error: "MCP session not found" });
        return;
      }

      if (!session) {
        const mcpServer = createMcpServer(household);
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: randomUUID,
          enableJsonResponse: true,
          onsessioninitialized: (newSessionId) => {
            sessions.set(newSessionId, { server: mcpServer, transport });
          },
          onsessionclosed: (closedSessionId) => {
            sessions.delete(closedSessionId);
          },
        });
        session = { server: mcpServer, transport };
        await mcpServer.connect(transport);
      }

      await session.transport.handleRequest(request, response);
    } catch (error) {
      console.error("MCP request failed:", error);
      if (response.headersSent) {
        response.destroy(error instanceof Error ? error : undefined);
      } else {
        sendJson(response, 500, { error: "MCP request failed" });
      }
    }
  });
}
