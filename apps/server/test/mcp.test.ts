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
  defaultHouseholdPreferences,
  getPreferencesOutputSchema,
  removeWatchlistOutputSchema,
  searchCatalogOutputSchema,
  updatePreferencesOutputSchema,
  watchlistOutputSchema,
} from "@scene-mate/shared";
import { recommendViewingOutputSchema } from "@scene-mate/shared/harmony";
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
        "recommend_viewing",
        "remove_from_watchlist",
        "search_catalog",
        "update_preferences",
      ],
    );

    const emptyWatchlist = await client.callTool(
      { name: "get_watchlist", arguments: {} },
      CallToolResultSchema,
    );
    assert.deepEqual(
      watchlistOutputSchema.parse(emptyWatchlist.structuredContent).watchlist,
      [],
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

    const harmony = await client.callTool(
      {
        name: "recommend_viewing",
        arguments: {
          availableMinutes: 45,
          query: "lighthearted",
          captionsRequired: true,
          preferredGenres: ["Family", "Comedy"],
        },
      },
      CallToolResultSchema,
    );
    const harmonyResult = recommendViewingOutputSchema.parse(harmony.structuredContent);
    assert.equal(harmony.isError, undefined);
    assert.ok(harmonyResult.recommendations.length > 0);
    assert.equal(harmonyResult.appliedConstraints.theme, "lighthearted");
    assert.equal(
      harmonyResult.recommendations[0]?.score,
      harmonyResult.recommendations[0]?.breakdown.total,
    );
    assert.match(
      harmony.content[0]?.type === "text" ? harmony.content[0].text : "",
      new RegExp(`${harmonyResult.recommendations[0]?.score}/100`),
    );

    const noHarmonyMatches = await client.callTool(
      {
        name: "recommend_viewing",
        arguments: { availableMinutes: 20, captionsRequired: true },
      },
      CallToolResultSchema,
    );
    const noHarmonyResult = recommendViewingOutputSchema.parse(
      noHarmonyMatches.structuredContent,
    );
    assert.equal(noHarmonyResult.recommendations.length, 0);
    assert.match(noHarmonyResult.explanation, /No title meets every hard requirement/);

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
    assert.deepEqual(
      getPreferencesOutputSchema.parse(preferences.structuredContent).preferences,
      defaultHouseholdPreferences,
    );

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

    const removed = await client.callTool(
      {
        name: "remove_from_watchlist",
        arguments: { titleIds: ["paper-comet", "paper-comet"] },
      },
      CallToolResultSchema,
    );
    const removedOutput = removeWatchlistOutputSchema.parse(removed.structuredContent);
    assert.deepEqual(removedOutput.removedIds, ["paper-comet"]);
    assert.deepEqual(removedOutput.watchlist.map((title) => title.id), ["moonlit-meadow"]);
    assert.match(removedOutput.message, /Removed 1 title/);

    const alreadyRemoved = await client.callTool(
      { name: "remove_from_watchlist", arguments: { titleIds: ["paper-comet"] } },
      CallToolResultSchema,
    );
    assert.deepEqual(
      removeWatchlistOutputSchema.parse(alreadyRemoved.structuredContent).removedIds,
      [],
    );

    const unknownRemoval = await client.callTool(
      { name: "remove_from_watchlist", arguments: { titleIds: ["unknown-title"] } },
      CallToolResultSchema,
    );
    assert.equal(unknownRemoval.isError, true);
    assert.match(
      unknownRemoval.content[0]?.type === "text" ? unknownRemoval.content[0].text : "",
      /Unknown catalog title ID/,
    );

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

    const invalidHarmony = await client.callTool(
      {
        name: "recommend_viewing",
        arguments: { availableMinutes: 40, targetMinutes: 41 },
      },
      CallToolResultSchema,
    );
    assert.equal(invalidHarmony.isError, true);
    assert.match(
      invalidHarmony.content[0]?.type === "text" ? invalidHarmony.content[0].text : "",
      /Target duration must not exceed/,
    );

    const list = await client.callTool(
      { name: "get_watchlist", arguments: {} },
      CallToolResultSchema,
    );
    assert.deepEqual(
      watchlistOutputSchema.parse(list.structuredContent).watchlist.map((title) => title.id),
      ["moonlit-meadow"],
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
    const removed = await client.callTool(
      { name: "remove_from_watchlist", arguments: { titleIds: ["paper-comet"] } },
      CallToolResultSchema,
    );
    assert.deepEqual(
      removeWatchlistOutputSchema.parse(removed.structuredContent).removedIds,
      ["paper-comet"],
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
    assert.deepEqual(
      getPreferencesOutputSchema.parse(persistedPreferences.structuredContent).preferences,
      {
        ...defaultHouseholdPreferences,
        maxAgeRating: "G",
        captionsRequired: false,
      },
    );
    const persistedWatchlist = await client.callTool(
      { name: "get_watchlist", arguments: {} },
      CallToolResultSchema,
    );
    assert.deepEqual(
      watchlistOutputSchema.parse(persistedWatchlist.structuredContent).watchlist.map((title) => title.id),
      [],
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
