import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { createHttpServer } from "../src/app.js";
import { HouseholdStore } from "../src/household.js";

async function startServer() {
  const directory = await mkdtemp(join(tmpdir(), "scene-mate-http-"));
  const server = createHttpServer(new HouseholdStore(join(directory, "household.json")));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return {
    server,
    directory,
    endpoint: new URL(`http://127.0.0.1:${address.port}/mcp`),
  };
}

async function closeServer(server: ReturnType<typeof createHttpServer>, directory: string) {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  await rm(directory, { recursive: true, force: true });
}

test("MCP accepts the Vite origin and rejects non-allowlisted origins", async () => {
  const { server, directory, endpoint } = await startServer();
  const client = new Client({ name: "scene-mate-origin-test", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: { Origin: "http://127.0.0.1:5173" } },
  });

  try {
    await client.connect(transport);
    assert.ok(transport.sessionId);
    assert.equal((await client.listTools()).tools.length, 7);

    const rejected = await fetch(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        Origin: "https://attacker.example",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: LATEST_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: "untrusted-origin", version: "0.1.0" },
        },
      }),
    });
    assert.equal(rejected.status, 403);
    assert.match(await rejected.text(), /Origin is not allowed/);
  } finally {
    await client.close();
    await closeServer(server, directory);
  }
});

test("MCP rejects missing and deleted sessions and closes terminated sessions", async () => {
  const { server, directory, endpoint } = await startServer();
  const client = new Client({ name: "scene-mate-session-test", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(endpoint);

  try {
    await client.connect(transport);
    const sessionId = transport.sessionId;
    assert.ok(sessionId);
    await transport.terminateSession();

    const deletedSessionResponse = await fetch(endpoint, {
      method: "POST",
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": LATEST_PROTOCOL_VERSION,
        "MCP-Session-Id": sessionId,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    assert.equal(deletedSessionResponse.status, 404);
    assert.deepEqual(await deletedSessionResponse.json(), {
      jsonrpc: "2.0",
      error: { code: -32001, message: "Session not found" },
      id: null,
    });

    const uninitializedResponse = await fetch(endpoint, {
      method: "POST",
      headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list", params: {} }),
    });
    assert.equal(uninitializedResponse.status, 400);
  } finally {
    await client.close();
    await closeServer(server, directory);
  }
});
