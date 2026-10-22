# SceneMate

SceneMate is a shared-viewing concierge demo. Its Harmony Engine ranks fictional catalog titles using a small, deterministic group-consensus model, explains individual compromises, and sends every search, recommendation, preference read, and confirmed watchlist mutation through the official TypeScript MCP SDK over Streamable HTTP (`2025-11-25`).

The catalog is simulated. SceneMate does not assert that any title is available on a real service. Accessibility and age metadata is only treated as verified when explicitly present; unknown metadata cannot satisfy a mandatory requirement. No API keys, accounts, AWS credentials, or hardware are required in local mode.

## Local setup

Requirements: Node.js 20.19+ (or 22.12+) and npm 10+.

From the repository root:

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5173>. Vite proxies `/mcp` and `/health` to the loopback MCP server at port 3001. The browser lazily loads the official MCP client, establishes a Streamable HTTP session, discovers tools, and calls `search_catalog`, `recommend_viewing`, `get_household_preferences`, `get_watchlist`, `create_watchlist`, `remove_from_watchlist`, and `update_preferences`. The activity panel shows tool names, arguments, status, readable output, and structured output.

The documented development ports are pinned to avoid silently changing the browser Origin. To run a second local instance, set both `SCENEMATE_WEB_PORT` and `SCENEMATE_MCP_PORT`; the proxy target and local Origin allowlist use those same values.

Local household preferences and watchlist changes persist atomically in `apps/server/data/household.json`, resolved relative to the server package rather than the caller's working directory. Reads do not create or rewrite state. Set `SCENEMATE_DATA_FILE` to use another path (relative overrides resolve from the server process working directory). Invalid or unavailable storage is reported; additions and preference changes require review and confirmation, while reversible watchlist removal is immediate.

The MCP endpoint binds only to `127.0.0.1`. It accepts browser `Origin` headers from the documented Vite origins `http://127.0.0.1:5173` and `http://localhost:5173`, and permits requests without an `Origin` header for native MCP clients. Other origins are rejected. The Vite proxy keeps browser MCP traffic same-origin, so no permissive CORS policy is required. This local allowlist and loopback binding are not a production or public-host security configuration.

## Demo flow

The first run seeds two clearly labeled demonstration profiles with different genre preferences. Try:

1. Keep the 45-minute availability, 45-minute target, captions requirement, and “lighthearted” theme.
2. Request a Harmony recommendation. The theme affects relevance points, not eligibility. With the sample group, **Paper Comet** is the balanced result: it matches one stated genre for both demo profiles, while Small Town Orbit fits one profile strongly and the other not at all.
3. Expand the profile-fit detail, compare it with another title, and inspect the MCP `recommend_viewing` result.
4. Add a title through **Review watchlist addition**, then explicitly confirm. Reload and verify it is still listed. Use its **Remove** action to remove it immediately; the action is reversible by adding it again. Reload to verify it remains removed.
5. Change a participant genre in **Viewing preferences**, review and save the change, and rerun Harmony to see the ranking change.

The profiles are examples, not inferred or real preferences. Editing and saving them marks them as user-supplied.

## Harmony consensus model

Hard requirements are checked before scoring: runtime must not exceed available minutes; age suitability must be known and within the stricter of household/request age limits; explicitly required captions and audio description must be verified available. A missing age rating excludes a title. Missing accessibility metadata excludes a title only when that feature is required; otherwise the UI labels it “not verified” and awards no availability points.

The deterministic score (0–100) is the sum of:

| Component | Points | Definition |
|---|---:|---|
| Participant average | 30 | Mean of each profile’s genre fit |
| Weakest participant | 35 | Minimum individual genre fit; gives a real penalty to one-sided picks |
| Participant coverage | 15 | Share of profiles with at least one preferred genre match |
| Shared household fit | 10 | Share of shared preferred genres matched |
| Theme relevance | 5 | Share of theme words found in title, synopsis, or genre metadata |
| Target runtime fit | 5 | `round(5 × max(0, 1 − abs(runtime − target) / target))`; zero when no target is supplied |

Precisely, first compute each profile’s genre fit as `round(100 × matched preferred genres / number of that profile’s stated genres)`. Then compute the six point components with independent integer rounding:

```text
participantAverage = round(0.30 × mean(profile fits))
weakestParticipant = round(0.35 × min(profile fits))
participantCoverage = round(15 × profiles with ≥1 genre match / profile count)
sharedHouseholdFit = round(10 × matched shared genres / shared preferred genre count)
themeRelevance = round(5 × matching non-stopword theme tokens / non-stopword theme token count)
targetRuntimeFit = round(5 × max(0, 1 − abs(runtime − target) / target))
consensusScore = sum(the six components)
```

Empty denominators contribute zero. Theme tokenization ignores common stopwords and matches complete words, not substrings. If no participant profiles exist but shared genres do, the engine uses those genres as a single `Household preferences` proxy; it does not invent a person. With neither profiles nor shared genres, participant components are zero. A title’s score is not a probability, review, sentiment estimate, or prediction of enjoyment. The model only compares declared preferences and catalog metadata; six profiles maximum and genre-only matching are intentional demo limitations. Ties use stable, locale-independent catalog ID ordering. Theme text is soft relevance, never an exact-match exclusion. `recommend_viewing` also accepts legacy `query` input as an alias for `theme`.

## Optional AWS S3 persistence

Local file persistence remains the default. S3 is an optional adapter using the official AWS SDK for JavaScript v3; explicitly select it to avoid accidental cloud use:

```powershell
$env:SCENEMATE_STORAGE = "s3"
$env:SCENEMATE_S3_BUCKET = "your-existing-test-bucket"
$env:SCENEMATE_S3_KEY = "scenemate/household.json"
$env:AWS_REGION = "your-bucket-region"
npm run dev
```

Omit `SCENEMATE_S3_KEY` to use `scenemate/household.json`. Credentials are resolved using the AWS SDK’s standard Node.js credential provider chain (for example, an already configured IAM Identity Center profile); do not put credentials in the repository or `.env` files. S3 operations do not fall back to local storage if AWS is unavailable or access is denied. One server process serializes its mutations; this small adapter is not a multi-writer/distributed-lock solution.

Grant the runtime identity only `s3:GetObject` and `s3:PutObject` on the single configured object, for example:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": ["s3:GetObject", "s3:PutObject"],
    "Resource": "arn:aws:s3:::YOUR_BUCKET/scenemate/household.json"
  }]
}
```

The app does not create buckets or other AWS resources. S3 requests and stored bytes may incur normal regional S3 charges; use an existing test bucket, keep only this small state object, and delete it when finished if you no longer need the state (`aws s3 rm "s3://$env:SCENEMATE_S3_BUCKET/$env:SCENEMATE_S3_KEY"` from PowerShell; specify the default key if you omitted the key setting).

To verify a real AWS round trip, configure an **existing test bucket**, region, and credentials with `PutObject`, `GetObject`, and `DeleteObject` permission only under a dedicated test prefix, then explicitly authorize the temporary write/delete:

```powershell
$env:SCENEMATE_S3_BUCKET = "your-existing-test-bucket"
$env:AWS_REGION = "your-bucket-region"
$env:SCENEMATE_S3_TEST_PREFIX = "scenemate-integration-checks"
npm run verify:aws -- --confirm-s3-write
```

The script writes a uniquely named temporary JSON object, reads and compares it, then deletes that exact object. It refuses to write without the confirmation flag. This project’s environment had no AWS CLI or configured credentials, and no live S3 write/read was performed. AWS behavior is covered by isolated adapter tests only; that is not evidence of actual service usage. The exact hackathon edition/rulebook was not present in the repository and could not be verified from an authoritative event page during this work, so no AWS Builder eligibility claim is made. Check the organizer’s current rules before submission.

## AWS and external-tool verification

SceneMate includes an optional Amazon S3 persistence adapter using the AWS SDK for JavaScript v3. Its behavior is covered by isolated adapter tests, but a live AWS S3 round trip has not been verified in this environment.

Kiro Crew installation or successful agent execution has not been verified. No claim of live AWS usage or eligibility for an AWS-specific hackathon challenge is made.

See the optional S3 instructions above if you want to configure and verify the integration independently.

## Verification commands

```sh
npm ci
npm run build
npm run typecheck
npm test
npm audit
npm run test:e2e
```

- `npm test` runs unit tests plus MCP protocol integration tests over Streamable HTTP, including local persistence and the S3 adapter with a fake object client.
- `npm run test:e2e` starts isolated local server/web services on ports 5174 and 3002 by default and runs the Playwright Chromium workflow with a per-run temporary household file. Install Chromium once if needed: `npx playwright install chromium`. Override both ports together with `SCENEMATE_WEB_PORT` and `SCENEMATE_MCP_PORT`.
- `npm audit` checks installed dependencies against npm's advisories.
- `npm run verify:aws -- --confirm-s3-write` is a separate, opt-in real-service check that requires an existing AWS test resource and explicit permission; it is not part of CI or the default tests.

Latest release verification for this working-tree revision:

| Command | Result |
|---|---|
| `npm ci` | Not rerun: existing development servers were left untouched because a clean install removes `node_modules`; manifests and lockfile are unchanged, and the previous clean-install check passed with 215 packages |
| `npm run build` | Passed; largest JavaScript chunk 357.66 kB, below Vite's 500 kB warning threshold |
| `npm run typecheck` | Passed |
| `npm test` | Passed; 33 tests |
| `npm run test:e2e` | Passed; 5 Playwright tests on isolated ports 5174/3002, including removal failure handling and persistence after reload |
| `npm audit` | Passed; 0 vulnerabilities |
| `git diff --check` | Passed |

The production build still reports two harmless Rollup warnings about Zod `@__PURE__` annotation placement. The client SDK is loaded asynchronously so it does not inflate the initial bundle.

## Architecture

- `apps/web` — React, Vite, official MCP browser client, accessible workflow and review UI
- `apps/server` — Node.js MCP server, Streamable HTTP, local/S3 state adapters
- `packages/shared` — fictional catalog, shared validation, and deterministic Harmony consensus model

See [the architecture and MCP request flow](./docs/ARCHITECTURE.md), [the timed demo script](./docs/DEMO_SCRIPT.md), [the factual developer friction log](./docs/FRICTION_LOG.md), and [the Devpost copy draft](./docs/DEVPOST_DRAFT.md).
