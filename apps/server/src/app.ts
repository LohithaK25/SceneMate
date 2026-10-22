import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { createHouseholdStore } from "./storage.js";
import type { HouseholdStateStore } from "./household.js";
import { createMcpServer } from "./mcp.js";

interface McpSession {
  server: ReturnType<typeof createMcpServer>;
  transport: StreamableHTTPServerTransport;
}

const webPort = Number(process.env.SCENEMATE_WEB_PORT ?? 5173);
const allowedMcpOrigins = new Set([
  `http://127.0.0.1:${webPort}`,
  `http://localhost:${webPort}`,
]);

function sendJson(
  response: ServerResponse,
  statusCode: number,
  payload: Record<string, unknown>,
): void {
  response.writeHead(statusCode, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

export function createHttpServer(household: HouseholdStateStore = createHouseholdStore()): Server {
  const sessions = new Map<string, McpSession>();

  const httpServer = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const requestUrl = new URL(request.url ?? "/", "http://localhost");

    if (requestUrl.pathname === "/health" && request.method === "GET") {
      sendJson(response, 200, {
        status: "ok",
        service: "SceneMate MCP",
        protocolVersion: LATEST_PROTOCOL_VERSION,
      });
      return;
    }

    const origin = request.headers.origin;
    if (requestUrl.pathname === "/mcp" && origin !== undefined &&
      (Array.isArray(origin) || !allowedMcpOrigins.has(origin))) {
      sendJson(response, 403, { error: "Origin is not allowed for the local MCP endpoint." });
      return;
    }

    if (requestUrl.pathname !== "/mcp") {
      sendJson(response, 404, { error: "Not found" });
      return;
    }

    try {
      const requestedSessionId = request.headers["mcp-session-id"];
      const sessionId = Array.isArray(requestedSessionId) ? undefined : requestedSessionId;
      if (Array.isArray(requestedSessionId)) {
        sendJson(response, 400, { error: "A single MCP session ID is required." });
        return;
      }
      let session = sessionId ? sessions.get(sessionId) : undefined;

      if (sessionId && !session) {
        sendJson(response, 404, {
          jsonrpc: "2.0",
          error: { code: -32001, message: "Session not found" },
          id: null,
        });
        return;
      }

      if (!session) {
        const mcpServer = createMcpServer(household);
        let initializedSessionId: string | undefined;
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: randomUUID,
          enableJsonResponse: true,
          onsessioninitialized: (newSessionId) => {
            initializedSessionId = newSessionId;
            sessions.set(newSessionId, { server: mcpServer, transport });
          },
          onsessionclosed: async (closedSessionId) => {
            const closedSession = sessions.get(closedSessionId);
            sessions.delete(closedSessionId);
            if (closedSession) await closedSession.server.close();
          },
        });
        session = { server: mcpServer, transport };
        try {
          await mcpServer.connect(transport);
          await transport.handleRequest(request, response);
        } finally {
          if (!initializedSessionId) await mcpServer.close();
        }
        return;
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

  httpServer.on("close", () => {
    const openSessions = [...sessions.values()];
    sessions.clear();
    for (const { server: mcpServer } of openSessions) {
      void mcpServer.close().catch((error: unknown) => {
        console.error("Failed to close MCP session during server shutdown:", error);
      });
    }
  });

  return httpServer;
}
