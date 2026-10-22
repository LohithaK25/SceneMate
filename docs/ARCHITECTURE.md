# SceneMate architecture

SceneMate is a local shared-viewing concierge demo. The browser performs actual MCP tool calls to a local TypeScript server; the server validates requests, reads the fictional catalog and household state, and returns readable plus structured results.

```mermaid
flowchart LR
  Person[Household reviewer]
  UI[React + Vite browser app]
  Client[Official TypeScript MCP client]
  Proxy[Vite same-origin proxy]
  Server[Node.js MCP server]
  OriginGate[Exact local Origin allowlist]
  Tools[search_catalog<br/>recommend_viewing<br/>preferences + watchlist<br/>remove_from_watchlist]
  Harmony[Shared Harmony scorer]
  Catalog[(Deterministic fictional catalog)]
  State[Household state interface]
  Local[(Atomic local JSON file<br/>default)]
  S3[(Optional S3 object<br/>explicit opt-in)]

  Person --> UI
  UI --> Client
  Client -->|Streamable HTTP / JSON-RPC| Proxy
  Proxy --> Server
  Server --> OriginGate
  OriginGate --> Tools
  Tools --> Catalog
  Tools --> Harmony
  Harmony --> Catalog
  Harmony --> State
  Tools --> State
  State --> Local
  State -. SCENEMATE_STORAGE=s3 .-> S3
```

## Request path

1. On page load, the browser lazily loads the official MCP client SDK, initializes a Streamable HTTP session through Vite's `/mcp` proxy, lists tools, and reads saved preferences and watchlist.
2. Catalog search and Harmony recommendations call MCP tools. The server validates inputs and returns text plus structured output; recommendation order and score are produced only by shared server-side logic.
3. Harmony screens hard constraints before ranking. Its consensus score balances the mean and minimum stated participant genre fit, group coverage, shared household preferences, soft theme relevance, and optional target-runtime closeness. Participant profiles are explicit and validated; seeded demo profiles are labeled.
4. Watchlist additions and preference changes are reviewed and explicitly confirmed before `create_watchlist` or `update_preferences` are called. Removing a saved title is reversible, so its accessible **Remove** action calls `remove_from_watchlist` immediately; the browser updates only after the MCP response confirms persistence. The visible activity feed shows actual names, arguments, status, and MCP output.
5. Local JSON persistence is the default. An interface-backed S3 adapter can be selected explicitly and uses the official AWS SDK. S3 errors surface and do not fall back to local state.

The MCP server binds to loopback and checks browser `Origin` values against the two documented Vite origins. Requests without `Origin` remain available to native MCP clients. This local protection is not intended for public hosting; the Vite server pins its documented port so its origin remains on the allowlist.

## Components

- `apps/web` — React UX, browser MCP client, comparison, profile editing, confirmation, and activity panel.
- `apps/server` — MCP SDK server, Streamable HTTP transport, health endpoint, persistence selection and adapters.
- `packages/shared` — Zod schemas, catalog fixture, and deterministic Harmony algorithm shared between server and browser.
- `apps/server/test` — unit, persistence, adapter and MCP integration tests.
- `e2e` — Playwright browser flow against isolated local state.

## Boundaries and limitations

- The ten catalog records and all availability metadata are fictional demo data, not service listings.
- Missing age/accessibility metadata is never presented as verified; unknown age fails eligibility and unknown required accessibility fails eligibility.
- Scores are deterministic comparisons of supplied genre preferences and metadata, not predictions of human enjoyment.
- Demo profiles are examples until users edit and save them; no identity, account, or inferred preference system exists.
- The local persistence adapter serializes operations within one process. The S3 adapter is a small single-object demo, not a distributed multi-writer store.
- No live AWS service round trip or hackathon eligibility has been verified in this environment.
