import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  catalogTitles,
  createWatchlistInputSchema,
  createWatchlistOutputSchema,
  getPreferencesOutputSchema,
  removeWatchlistInputSchema,
  removeWatchlistOutputSchema,
  searchCatalog,
  searchCatalogInputSchema,
  searchCatalogOutputSchema,
  toCatalogResult,
  updatePreferencesInputSchema,
  updatePreferencesOutputSchema,
  watchlistOutputSchema,
} from "@scene-mate/shared";
import type { HouseholdStateStore } from "./household.js";
import {
  recommendViewing,
  recommendViewingInputSchema,
  recommendViewingOutputSchema,
} from "@scene-mate/shared/harmony";

export function createMcpServer(household: HouseholdStateStore): McpServer {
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
                  `${title.title} (${title.durationMinutes} min, ${title.ageRating ?? "age suitability not verified"}) — ${title.genres.join(", ")}. Captions ${availabilityText(title.captionsAvailable)}; audio description ${availabilityText(title.audioDescriptionAvailable)}. ${title.synopsis}`,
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
    "recommend_viewing",
    {
      title: "Recommend a harmonious shared watch",
      description:
        "Rank catalog titles for a shared viewing request. Duration, verified age suitability, and explicitly required accessibility are hard constraints. Themes are soft relevance signals. A transparent consensus score balances average and weakest participant genre fit, participant coverage, shared household preferences, theme relevance, and optional target-duration fit. Scores describe catalog metadata only; they do not predict enjoyment.",
      inputSchema: recommendViewingInputSchema,
      outputSchema: recommendViewingOutputSchema,
    },
    async (input) => {
      const preferences = await household.getPreferences();
      const result = recommendViewing(input, preferences);
      const rankedText =
        result.recommendations.length === 0
          ? "No eligible titles.\n"
          : `${result.recommendations
              .map(
                (candidate, index) =>
                  `${index + 1}. ${candidate.title.title} — ${candidate.score}/100\n   ${candidate.reasons.join("; ")}\n   Profile fit: ${candidate.participantFits.map((fit) => `${fit.name} ${fit.fit}%`).join(", ") || "no participant profiles supplied"}${candidate.alternativeFor.length ? `\n   Alternative genre may suit: ${candidate.alternativeFor.join(", ")}` : ""}${candidate.tradeoffs.length ? `\n   Trade-offs: ${candidate.tradeoffs.join("; ")}` : ""}`,
              )
              .join("\n")}\n`;
      const excludedText =
        result.exclusions.length === 0
          ? "No titles excluded by hard constraints."
          : `Excluded by hard constraints:\n${result.exclusions
              .map(
                (excluded) =>
                  `- ${excluded.title.title}: ${excluded.reasons.join("; ")}`,
              )
              .join("\n")}`;
      return {
        content: [
          {
            type: "text",
            text: `${result.explanation}\n\n${result.formula}\n\n${rankedText}\n${excludedText}`,
          },
        ],
        structuredContent: result,
      };
    },
  );

  server.registerTool(
    "get_household_preferences",
    {
      title: "Get household preferences",
      description: "Read saved household age/accessibility settings, shared genre preferences, and explicitly supplied participant genre profiles.",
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
    "remove_from_watchlist",
    {
      title: "Remove titles from the watchlist",
      description:
        "Remove one or more known catalog titles from the saved household watchlist. Repeated IDs are deduplicated; known titles that are already absent are ignored.",
      inputSchema: removeWatchlistInputSchema,
      outputSchema: removeWatchlistOutputSchema,
    },
    async (input) => {
      const { removedIds, state } = await household.removeFromWatchlist(input);
      const savedIds = new Set(state.watchlistIds);
      const watchlist = catalogTitles.filter((title) => savedIds.has(title.id)).map(toCatalogResult);
      const message =
        removedIds.length === 0
          ? "None of the selected titles were on the watchlist."
          : `Removed ${removedIds.length} title${removedIds.length === 1 ? "" : "s"} from the watchlist.`;
      return {
        content: [{ type: "text", text: `${message} Watchlist now has ${watchlist.length} title(s).` }],
        structuredContent: { removedIds, watchlist, message },
      };
    },
  );

  server.registerTool(
    "update_preferences",
    {
      title: "Update household preferences",
      description: "Save household age/accessibility settings, shared genres, or up to six explicit participant genre profiles. Validate every preference before saving.",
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

function availabilityText(value: boolean | null): string {
  if (value === null) return "not verified";
  return value ? "verified available" : "verified unavailable";
}
