# Devpost draft — SceneMate

*Submission copy draft. No project has been published and no demo video has been recorded by this task.*

## Project name

SceneMate — a better shared pick for tonight

## Short description

SceneMate is a shared-viewing concierge that helps households choose a film or show everyone can live with. Its explainable Harmony Engine balances explicitly stated genre preferences, hard runtime and accessibility requirements, and optional themes—then shows the compromise instead of hiding it behind a generic recommendation.

## The problem

Picking something to watch together is often a negotiation: one viewer wants one genre, another wants something else, and time or accessibility needs can rule out otherwise popular choices. A single “best match” can overfit to one person. SceneMate makes the constraints and compromises visible so a group can choose together.

## What it does

- Searches a deterministic fictional catalog with duration, age, captions and audio-description attributes.
- Screens hard constraints before ranking; a score cannot override mandatory age or accessibility requirements.
- Ranks candidates using a deterministic group-consensus score that rewards balanced stated-preference fit and makes unmet preferences visible.
- Treats a theme such as “lighthearted” as soft relevance, not an exact keyword filter.
- Compares the best group compromise with alternatives and explains who may prefer another option based only on declared genres.
- Uses an actual MCP client/server workflow over Streamable HTTP for search, recommendations, preferences and watchlist actions.
- Requires explicit confirmation before changing household preferences or watchlist; persists local demo state across reloads.

## Technical highlights

- React, Vite and TypeScript browser client.
- Node.js TypeScript server using the official Model Context Protocol TypeScript SDK and Streamable HTTP.
- Shared Zod input/output schemas, fictional catalog and consensus scorer.
- Deterministic score components: average profile fit (30), weakest profile fit (35), participant coverage (15), shared household fit (10), theme relevance (5), target-runtime closeness (5).
- Atomic local JSON persistence by default; optional official AWS SDK S3 adapter is implemented but has not been live-verified.
- Unit, MCP protocol integration and Playwright end-to-end test suites.

## Limitations and status

Catalog titles and their availability metadata are fictional; no real streaming-provider availability is claimed. Harmony scores compare supplied metadata and preferences; they do not predict enjoyment or infer personality. AWS Builder eligibility for the organizer's current rules and a live S3 round trip have not been verified. Historical PowerShell history contains Kiro Crew command attempts, but no successful authenticated Kiro Crew task is evidenced or claimed. No deployment, external open-source contribution, or video recording is claimed here.
