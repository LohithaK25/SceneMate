import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema, LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import {
  createWatchlistOutputSchema,
  getPreferencesOutputSchema,
  searchCatalogOutputSchema,
  updatePreferencesOutputSchema,
  watchlistOutputSchema,
} from "@scene-mate/shared";
import { createHttpServer } from "../src/app.js";
import { HouseholdStore } from "../src/household.js";

async function connect(server: ReturnType<typeof createHttpServer>): Promise<Client> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const client = new Client({ name: "scene-mate-test", version: "0.1.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${address.port}/mcp`)),
  );
  return client;
}

async function closeClientAndServer(
  client: Client,
  server: ReturnType<typeof createHttpServer>,
): Promise<void> {
  await client.close();
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

test("MCP initializes, discovers tools, searches, mutates, and returns structured results", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scen-mate-mcp-"));
  const server = createHttpServer(new HouseholdStore(join(directory, "household.json")));
  let client: Client | undefined;

  try {
    client = await connect(server);
    assert.equal(client.getServerVersion()?.name, "scene-mate");
    assert.equal(client.getServerCapabilities().tools !== undefined, true);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [
        "create_watchlist",
        "get_household_preferences",
        "get_watchlist",
        "search_catalog",
        "update_preferences",
      ],
    );

    const search = await client.callTool(
      {
        name: "search_catalog",
        arguments: {
          query: "stars",
          maxDurationMinutes: 45,
          maxAgeRating: "PG",
          captionsAvailable: true,
        },
      },
      CallToolResultSchema,
    );
    assert.equal(search.isError, undefined);
    const searchOutput = searchCatalogOutputSchema.parse(search.structuredContent);
    assert.deepEqual(searchOutput.results.map((title) => title.id), ["paper-comet"]);
    assert.match(search.content[0]?.type === "text" ? search.content[0].text : "", /Found 1 title/);

    const empty = await client.callTool(
      { name: "search_catalog", arguments: { query: "unicorns" } },
      CallToolResultSchema,
    );
    assert.equal(searchCatalogOutputSchema.parse(empty.structuredContent).results.length, 0);
    assert.match(empty.content[0]?.type === "text" ? empty.content[0].text : "", /No catalog titles/);

    const preferences = await client.callTool(
      { name: "get_household_preferences", arguments: {} },
      CallToolResultSchema,
    );
    assert.deepEqual(getPreferencesOutputSchema.parse(preferences.structuredContent).preferences, {
      maxAgeRating: "PG",
      captionsRequired: true,
      audioDescriptionRequired: false,
    });

    const update = await client.callTool(
      {
        name: "update_preferences",
        arguments: { maxAgeRating: "G", audioDescriptionRequired: true },
      },
      CallToolResultSchema,
    );
    const updated = updatePreferencesOutputSchema.parse(update.structuredContent);
    assert.equal(updated.preferences.maxAgeRating, "G");
    assert.equal(updated.preferences.audioDescriptionRequired, true);

    const add = await client.callTool(
      { name: "create_watchlist", arguments: { titleIds: ["paper-comet", "moonlit-meadow"] } },
      CallToolResultSchema,
    );
    const added = createWatchlistOutputSchema.parse(add.structuredContent);
    assert.deepEqual(added.addedIds, ["paper-comet", "moonlit-meadow"]);
    assert.equal(added.watchlist.length, 2);
    assert.match(add.content[0]?.type === "text" ? add.content[0].text : "", /Added 2 titles/);

    const duplicate = await client.callTool(
      { name: "create_watchlist", arguments: { titleIds: ["paper-comet"] } },
      CallToolResultSchema,
    );
    assert.deepEqual(createWatchlistOutputSchema.parse(duplicate.structuredContent).addedIds, []);

    const invalid = await client.callTool(
      { name: "create_watchlist", arguments: { titleIds: ["unknown-title"] } },
      CallToolResultSchema,
    );
    assert.equal(invalid.isError, true);
    assert.match(invalid.content[0]?.type === "text" ? invalid.content[0].text : "", /Unknown catalog title ID/);

    const invalidSearch = await client.callTool(
      { name: "search_catalog", arguments: { genre: "Documentary" } },
      CallToolResultSchema,
    );
    assert.equal(invalidSearch.isError, true);
    assert.match(invalidSearch.content[0]?.type === "text" ? invalidSearch.content[0].text : "", /Invalid option/);

    const list = await client.callTool(
      { name: "get_watchlist", arguments: {} },
      CallToolResultSchema,
    );
    assert.deepEqual(
      watchlistOutputSchema.parse(list.structuredContent).watchlist.map((title) => title.id),
      ["moonlit-meadow", "paper-comet"],
    );
  } finally {
    if (client) {
      await closeClientAndServer(client, server);
    } else if (server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await rm(directory, { recursive: true, force: true });
  }
});

test("health reports protocol version and state survives a server restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scen-mate-restart-"));
  const filePath = join(directory, "household.json");
  let server = createHttpServer(new HouseholdStore(filePath));
  let client: Client | undefined;

  try {
    client = await connect(server);
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const healthResponse = await fetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(healthResponse.status, 200);
    assert.equal((await healthResponse.json()).protocolVersion, LATEST_PROTOCOL_VERSION);
    await client.callTool(
      {
        name: "update_preferences",
        arguments: { maxAgeRating: "G", captionsRequired: false },
      },
      CallToolResultSchema,
    );
    await client.callTool(
      { name: "create_watchlist", arguments: { titleIds: ["paper-comet"] } },
      CallToolResultSchema,
    );
    await closeClientAndServer(client, server);
    client = undefined;

    server = createHttpServer(new HouseholdStore(filePath));
    client = await connect(server);
    assert.equal(client.getServerVersion()?.name, "scene-mate");
    const persistedPreferences = await client.callTool(
      { name: "get_household_preferences", arguments: {} },
      CallToolResultSchema,
    );
    assert.deepEqual(getPreferencesOutputSchema.parse(persistedPreferences.structuredContent).preferences, {
      maxAgeRating: "G",
      captionsRequired: false,
      audioDescriptionRequired: false,
    });
    const persistedWatchlist = await client.callTool(
      { name: "get_watchlist", arguments: {} },
      CallToolResultSchema,
    );
    assert.deepEqual(
      watchlistOutputSchema.parse(persistedWatchlist.structuredContent).watchlist.map((title) => title.id),
      ["paper-comet"],
    );
  } finally {
    if (client) {
      await closeClientAndServer(client, server);
    } else if (server.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await rm(directory, { recursive: true, force: true });
  }
});
