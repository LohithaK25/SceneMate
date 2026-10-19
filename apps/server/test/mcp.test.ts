import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { createHttpServer } from "../src/app.js";

test("Streamable HTTP initializes, lists search_catalog, and returns structured matches", async () => {
  const server = createHttpServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${address.port}/mcp`),
  );
  const client = new Client({ name: "scene-mate-test", version: "0.1.0" });

  try {
    const healthResponse = await fetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(healthResponse.status, 200);
    assert.equal((await healthResponse.json()).protocolVersion, LATEST_PROTOCOL_VERSION);

    await client.connect(transport);
    assert.equal(transport.protocolVersion, LATEST_PROTOCOL_VERSION);
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === "search_catalog"));

    const result = await client.callTool({
      name: "search_catalog",
      arguments: { query: "polar" },
    });
    const structuredContent = result.structuredContent as {
      results: Array<{ id: string; title: string }>;
    };

    assert.equal(structuredContent.results.length, 1);
    assert.equal(structuredContent.results[0]?.id, "aurora-station");
    assert.equal(structuredContent.results[0]?.title, "Aurora Station");
    assert.match(result.content[0]?.type === "text" ? result.content[0].text : "", /Found 1 title/);
  } finally {
    await client.close();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
