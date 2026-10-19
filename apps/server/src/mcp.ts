import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  searchCatalog,
  searchCatalogInputSchema,
  searchCatalogOutputSchema,
} from "@scene-mate/shared";

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: "scene-mate",
    version: "0.1.0",
  });

  server.registerTool(
    "search_catalog",
    {
      title: "Search the SceneMate catalog",
      description:
        "Find fictional movies and shows by title, genre, year, or description.",
      inputSchema: searchCatalogInputSchema,
      outputSchema: searchCatalogOutputSchema,
    },
    (input) => {
      const results = searchCatalog(input);
      const readableResults =
        results.length === 0
          ? "No catalog titles matched your search."
          : results
              .map(
                ({ title, genre, year, description }) =>
                  `${title} (${year}) — ${genre}: ${description}`,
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

  return server;
}
