# SceneMate

SceneMate is a local shared-viewing demo with a React browser client and a Node.js MCP server. The browser uses the official TypeScript MCP client SDK and Streamable HTTP transport; catalog searches are JSON-RPC `tools/call` requests, not REST calls.

## Requirements

- Node.js 20.19+ (or 22.12+)
- npm 10+

No API keys, cloud accounts, AWS credentials, or hardware are required.

## Install and run

From the repository root:

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The Vite development server proxies `/mcp` and `/health` to the MCP server at `http://127.0.0.1:3001`; no cross-origin browser requests or permissive CORS headers are needed. The server listens only on loopback.

The app initializes an MCP session on page load, lists the registered tools, and calls `search_catalog`, `get_household_preferences`, `get_watchlist`, `create_watchlist`, and `update_preferences` over Streamable HTTP. Search results can be selected for the watchlist; preference edits and watchlist additions each have a review step and an explicit confirmation before the MCP mutation call. The MCP activity panel shows the actual tool arguments, status, readable response, and structured output.

Household preferences and watchlist IDs are saved atomically in `apps/server/data/household.json`. Reads do not create or rewrite that file. Set `SCENEMATE_DATA_FILE` to choose another local file path. Invalid or unreadable saved state is reported as an MCP tool error; it is never silently replaced with defaults.

For diagnostics, open <http://127.0.0.1:5173/health> while the development server is running, or request <http://127.0.0.1:3001/health> directly.

## Verify

```sh
npm run build
npm run typecheck
npm test
```

Tests cover deterministic catalog filtering, state validation and persistence across store/server restarts, plus MCP initialization, tool discovery, and actual tool calls over Streamable HTTP. The browser workflow is also manually verified against the local app.

## Workspace

- `apps/web` — React, Vite, and TypeScript browser client
- `apps/server` — Node.js MCP server and Streamable HTTP transport
- `packages/shared` — catalog data, search validation, and shared result schemas
