import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  catalogTitles,
  createWatchlistInputSchema,
  createWatchlistOutputSchema,
  getPreferencesOutputSchema,
  searchCatalog,
  searchCatalogInputSchema,
  searchCatalogOutputSchema,
  toCatalogResult,
  updatePreferencesInputSchema,
  updatePreferencesOutputSchema,
  watchlistOutputSchema,
} from "@scene-mate/shared";
import { HouseholdStore } from "./household.js";

export function createMcpServer(household: HouseholdStore): McpServer {
  const server = new McpServer({
    name: "scene-mate",
    version: "0.1.0",
  });

  server.registerTool(
    "search_catalog",
    {
      title: "Search the SceneMate catalog",
      description:
        "Find fictional movies and shows by keyword, genre, duration, age rating, captions, and audio description.",
      inputSchema: searchCatalogInputSchema,
      outputSchema: searchCatalogOutputSchema,
    },
    (input) => {
      const results = searchCatalog(input).map(toCatalogResult);
      const readableResults =
        results.length === 0
          ? "No catalog titles matched those filters. Try relaxing a filter."
          : results
              .map(
                (title) =>
                  `${title.title} (${title.durationMinutes} min, ${title.ageRating}) — ${title.genres.join(", ")}. Captions ${title.captionsAvailable ? "available" : "unavailable"}; audio description ${title.audioDescriptionAvailable ? "available" : "unavailable"}. ${title.synopsis}`,
              )
              .join("\n");

      return {
        content: [
          {
            type: "text",
            text: `Found ${results.length} title${results.length === 1 ? "" : "s"}.\n${readableResults}`,
          },
        ],
        structuredContent: { results },
      };
    },
  );

  server.registerTool(
    "get_household_preferences",
    {
      title: "Get household preferences",
      description: "Read saved age-suitability and accessibility preferences.",
      inputSchema: {},
      outputSchema: getPreferencesOutputSchema,
    },
    async () => {
      const preferences = await household.getPreferences();
      return {
        content: [{ type: "text", text: JSON.stringify(preferences, null, 2) }],
        structuredContent: { preferences },
      };
    },
  );

  server.registerTool(
    "get_watchlist",
    {
      title: "Get the household watchlist",
      description: "Read saved titles in the household watchlist.",
      inputSchema: {},
      outputSchema: watchlistOutputSchema,
    },
    async () => {
      const savedIds = new Set(await household.getWatchlistIds());
      const watchlist = catalogTitles.filter((title) => savedIds.has(title.id)).map(toCatalogResult);
      return {
        content: [
          {
            type: "text",
            text:
              watchlist.length === 0
                ? "The household watchlist is empty."
                : `Watchlist contains ${watchlist.length} title${watchlist.length === 1 ? "" : "s"}:\n${watchlist.map((title) => title.title).join("\n")}`,
          },
        ],
        structuredContent: { watchlist },
      };
    },
  );

  server.registerTool(
    "create_watchlist",
    {
      title: "Add titles to the watchlist",
      description: "Add one or more catalog titles to the saved household watchlist.",
      inputSchema: createWatchlistInputSchema,
      outputSchema: createWatchlistOutputSchema,
    },
    async (input) => {
      const { addedIds, state } = await household.createWatchlist(input);
      const savedIds = new Set(state.watchlistIds);
      const watchlist = catalogTitles.filter((title) => savedIds.has(title.id)).map(toCatalogResult);
      const message =
        addedIds.length === 0
          ? "All selected titles were already on the watchlist."
          : `Added ${addedIds.length} title${addedIds.length === 1 ? "" : "s"} to the watchlist.`;
      return {
        content: [{ type: "text", text: `${message} Watchlist now has ${watchlist.length} title(s).` }],
        structuredContent: { addedIds, watchlist, message },
      };
    },
  );

  server.registerTool(
    "update_preferences",
    {
      title: "Update household preferences",
      description: "Save the household's age-suitability and accessibility preferences.",
      inputSchema: updatePreferencesInputSchema,
      outputSchema: updatePreferencesOutputSchema,
    },
    async (input) => {
      const state = await household.updatePreferences(input);
      const message = "Household preferences saved.";
      return {
        content: [{ type: "text", text: `${message}\n${JSON.stringify(state.preferences, null, 2)}` }],
        structuredContent: { preferences: state.preferences, message },
      };
    },
  );

  return server;
}
