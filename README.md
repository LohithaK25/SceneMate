# SceneMate

**Better movie nights, together.**

SceneMate is a household movie-recommendation experience built around a real **Model Context Protocol (MCP) client and self-hosted MCP server**. Instead of recommending a title that suits one person while leaving everyone else behind, SceneMate ranks a fictional catalog against the household's shared constraints and individual preferences, then explains the trade-offs.

> **Hackathon track: Alexa+ — self-hosted MCP server / simulated experience.**  
> SceneMate's browser client performs the MCP lifecycle (`initialize`, `tools/list`, and `tools/call`) over Streamable HTTP using protocol version `2025-11-25`. It demonstrates the Alexa+ simulated-experience path described in the hackathon rules; it does not claim to connect to a real Alexa+ device or partner-only developer tooling.

## Why SceneMate?

Choosing a movie together can become a negotiation over runtime, age suitability, accessibility, and very different tastes. SceneMate makes those constraints explicit and offers a transparent compromise instead of hiding the reasoning behind a black-box recommendation.

## What it does

- **Recommends for the group.** A deterministic Harmony consensus model considers individual genre fit, the weakest participant's fit, household overlap, theme relevance, and target runtime.
- **Applies hard requirements first.** Runtime, known age suitability, and explicitly required captions or audio description are checked before ranking. Unknown metadata cannot satisfy a required constraint.
- **Explains the trade-offs.** Inspect score components and individual profile fit, then compare candidate titles.
- **Uses real MCP tool calls.** The browser establishes a Streamable HTTP session, discovers tools, and calls the server. The activity panel exposes tool names, arguments, status, and results.
- **Makes changes reviewable.** Watchlist additions and preference changes require review and confirmation; watchlist removals are immediate and reversible.
- **Persists local state.** Watchlist and preference changes survive reloads using atomic local-file persistence.

The catalog and sample profiles are fictional demo data. SceneMate does **not** claim that a title is available on a real streaming service, and it does not infer real household preferences.

## See it working

- **Demo video:** Add the public YouTube or Vimeo URL to the Devpost submission. Keep the video under three minutes and show the working app and MCP interaction.
- **Architecture and MCP request flow:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **Developer friction log:** [`docs/FRICTION_LOG.md`](docs/FRICTION_LOG.md)
- **Devpost copy draft:** [`docs/DEVPOST_DRAFT.md`](docs/DEVPOST_DRAFT.md)

## Run locally

### Requirements

- Node.js 20.19+ (or 22.12+)
- npm 10+

### Start the app

From the repository root:

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. The development command starts the web app and MCP server. Keep the terminal running while using the demo.

Vite proxies `/mcp` and `/health` to the local MCP server. The browser uses the official TypeScript MCP client over Streamable HTTP and discovers these tools:

- `search_catalog`
- `recommend_viewing`
- `get_household_preferences`
- `get_watchlist`
- `create_watchlist`
- `remove_from_watchlist`
- `update_preferences`

The activity panel makes the client/server interaction inspectable rather than simulating tool calls in the UI.

### Verify the project

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
npm audit
```

Latest recorded verification for the submitted working-tree revision:

| Check | Result |
|---|---|
| TypeScript typecheck | Passed |
| Unit and MCP integration tests | 33 passed |
| Production build | Passed |
| Playwright end-to-end tests | 5 passed |
| `npm audit` | 0 vulnerabilities in the last recorded run |
| `git diff --check` | Passed |

The build reports two Rollup warnings about Zod `@__PURE__` annotation placement; the production build still completes successfully. The clean-install command was not rerun for this exact revision because existing development servers were left untouched; the package manifests and lockfile were unchanged from the previous clean-install check.

## How Harmony ranks candidates

SceneMate separates **eligibility** from **preference scoring**.

### 1. Hard constraints

A title is excluded when its runtime exceeds the available time, its age rating is missing or exceeds the stricter applicable age limit, or a required accessibility feature is not explicitly verified as available. Optional unknown accessibility information is disclosed as unverified rather than presented as fact.

### 2. Consensus score

Eligible titles receive a deterministic score from 0 to 100:

| Component | Maximum | Purpose |
|---|---:|---|
| Participant average | 30 | Rewards overall individual genre fit |
| Weakest participant | 35 | Penalizes recommendations that leave one person out |
| Participant coverage | 15 | Rewards giving each profile at least one genre match |
| Shared household fit | 10 | Rewards matching shared preferred genres |
| Theme relevance | 5 | Matches theme words in catalog metadata |
| Target runtime fit | 5 | Rewards proximity to the target duration |

Each component is independently rounded to an integer. Theme relevance is a soft signal, not an eligibility rule. The score is not a probability, review, sentiment estimate, or prediction of enjoyment; it compares declared preferences with the demo catalog. The current model intentionally uses genre-based matching and supports up to six participant profiles.

## Architecture

| Part | Responsibility |
|---|---|
| `apps/web` | React/Vite UI, official browser MCP client, accessible review and confirmation flows |
| `apps/server` | Node.js MCP server, Streamable HTTP endpoint, local and optional S3 storage adapters |
| `packages/shared` | Fictional catalog, shared validation, deterministic Harmony ranking model |
| `apps/server/test` | Unit and MCP protocol integration tests |
| `e2e` | Playwright browser workflow tests |

The local MCP endpoint binds to `127.0.0.1` and uses a narrow development Origin allowlist. This is a **local development configuration**, not a production/public-host security configuration.

## Storage and AWS status

Local file storage is the default. Preferences and watchlist state are persisted to `apps/server/data/household.json`, which is local runtime data and is excluded from Git.

An optional Amazon S3 adapter exists using the AWS SDK for JavaScript v3. It is covered by isolated adapter tests, but **a live S3 round trip was not performed** in the development environment. SceneMate does not claim verified live AWS usage or AWS Builder mini-challenge eligibility. S3 setup and the opt-in integration check are documented in the source code and test scripts; use an existing test bucket and explicitly authorize the temporary write/delete before running the real-service check.

## Scope and limitations

- Fictional catalog; no real streaming availability lookup.
- Demo profiles are examples, not real or inferred household preferences.
- Deterministic, metadata-based ranking; no trained recommendation model or claim to predict enjoyment.
- Genre matching and theme keyword matching are intentionally simple and explainable.
- Optional S3 persistence is implemented but has not been validated against a live AWS account.
- No real Alexa+ device or partner-only Alexa+ tooling connection is claimed. The project demonstrates the self-hosted MCP / simulated-experience path with a real browser MCP client.

## Built with

**TypeScript · React · Vite · Node.js · Model Context Protocol (MCP) · Streamable HTTP · Node.js test runner · Playwright · AWS SDK for JavaScript v3 (optional S3 adapter)**

## License

Released under the [MIT License](LICENSE).
