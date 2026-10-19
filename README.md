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

The app initializes an MCP session on page load, lists the registered tools, and calls `search_catalog` over Streamable HTTP when you submit a search. Expand **View actual MCP tool response** to inspect the protocol tool result, including `structuredContent`.

For diagnostics, open <http://127.0.0.1:5173/health> while the development server is running, or request <http://127.0.0.1:3001/health> directly.

## Verify

```sh
npm run build
npm run typecheck
npm test
```

The integration test starts the MCP HTTP server, connects with the official SDK client, lists tools, and searches the catalog through an actual MCP `tools/call`.

## Workspace

- `apps/web` — React, Vite, and TypeScript browser client
- `apps/server` — Node.js MCP server and Streamable HTTP transport
- `packages/shared` — catalog data, search validation, and shared result schemas
