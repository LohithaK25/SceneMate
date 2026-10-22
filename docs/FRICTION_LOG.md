# Developer friction log

This log records issues observed while building and verifying SceneMate. It is not a list of invented product pain points. Workarounds describe what was changed in the repository.

## 1. Playwright empty-state locator matched two copies

- **Expected:** the browser test should assert the no-eligible-recommendation message.
- **Actual:** the same message appeared in both the Harmony result and the MCP activity output, so a page-wide `getByText` locator failed strict mode because it matched two elements.
- **Workaround:** scope assertions to `.harmony-results`, the UI region under test.
- **Developer-tool feedback:** browser-test diagnostics should make duplicate matches and their nearest semantic regions easy to see; semantic scoping is more robust than page-wide text selectors.

## 2. Theme expectation became stale after theme semantics changed

- **Expected:** an impossible search phrase would produce no eligible recommendations.
- **Actual:** a theme is now a soft relevance signal, so a phrase absent from the catalog correctly does not exclude otherwise eligible titles.
- **Workaround:** test an actual hard-constraint empty state (one minute of availability) and keep a separate test proving an unmatched theme remains eligible with a disclosed trade-off.
- **Developer-tool feedback:** tests should assert the product rule, not reuse a text field as a proxy for hard filtering; naming and accessibility labels should distinguish theme from mandatory query constraints.

## 3. Nullable metadata exposed an unsafe age-rank lookup

- **Expected:** after representing unknown catalog suitability as `null`, the TypeScript build should identify every consumer that assumes an age rating exists.
- **Actual:** the first shared-package build failed with `Type 'null' cannot be used as an index type` in catalog filtering.
- **Workaround:** explicitly require a non-null age rating before rank comparison; unknown age fails age-filtered search and mandatory recommendation suitability.
- **Developer-tool feedback:** schema changes to allow unknown data should be paired with compiler-guided audits of all comparators and display strings.

## 4. Initial browser bundle exceeded Vite's warning threshold

- **Expected:** the initial UI chunk should remain under the configured 500 kB warning threshold.
- **Actual:** the pre-release build produced a 566.18 kB minified JavaScript chunk, despite passing all tests.
- **Workaround:** load the official MCP client and runtime result validator only when establishing a connection or making a tool call. The measured largest final chunk is 355.05 kB.
- **Developer-tool feedback:** production build output should report chunk sizes as a release check; code-splitting should preserve verification of the real protocol path rather than suppress the warning.

## 5. `stars` search had a historical browser timeout

- **Expected:** the seeded catalog's “Paper Comet” should be returned for the `stars` search because its synopsis mentions stars.
- **Actual:** an earlier browser test reportedly timed out for `stars` while `polar` succeeded. The historical cause is not established by current evidence.
- **Workaround / current evidence:** a deterministic catalog regression test checks the result, and the Playwright workflow runs `stars` through the actual MCP tool. These checks pass in the current release run.
- **Developer-tool feedback:** preserve the failing query, actual server response, locator, and browser trace when a UI timeout occurs; a successful neighboring query alone does not distinguish timing, fixture, or selector defects.

## 6. MCP request failed while the UI retained a connected status

- **Expected:** once a Streamable HTTP request can no longer reach the MCP endpoint, the UI should report the lost connection and offer a safe recovery.
- **Actual:** with the browser client connected, aborting the actual `tools/call` request for `recommend_viewing` reproduced `Failed to fetch`; the activity entry showed an error, but the header still said “MCP connected” and the Harmony panel showed zero eligible recommendations. The captured JSON-RPC request had `method: "tools/call"`, `params.name: "recommend_viewing"`, and the expected 45-minute/captions arguments. No server response or server stack trace existed for this controlled failure because the browser request was aborted before reaching the server. The previously attached browser also recorded `ERR_CONNECTION_REFUSED` while the local dev process was stopped.
- **Root cause and workaround:** the client did not listen to Streamable HTTP transport `onerror` or `onclose`, so connectivity state and discovered-tool readiness stayed stale after a failed network request. The client now marks itself disconnected, clears readiness, displays an actionable error and reload-to-reconnect action, and distinguishes a failed request from a valid zero-result response. A regression test covers failure and recovery; an MCP integration assertion confirms recommendations work with an empty watchlist.
- **Developer-tool feedback:** browser diagnostics should correlate JSON-RPC method/session headers with failed network events and clearly distinguish a request aborted before server handling from a server-side tool error.

## 7. Harmony-originated watchlist review was hidden before catalog search

- **Expected:** a user who has selected a recommendation should be able to review the watchlist change without performing an unrelated catalog search.
- **Actual:** the review panel was nested inside the conditional catalog-search results section, so choosing **Review watchlist addition** from a Harmony card did not display the confirmation unless catalog search had already been run.
- **Workaround:** render the shared pending-change confirmation outside the catalog-search conditional. The Playwright Harmony workflow now opens and cancels this confirmation without a catalog search; the separate end-to-end workflow confirms a change and verifies persistence after reload.
- **Developer-tool feedback:** browser tests should cover shared confirmation UI from every entry point, not only the catalog-search path.

## 8. Workspace startup resolved the household file under the wrong directory

- **Expected:** the local state file should remain at the documented `apps/server/data/household.json` path when started through npm workspace scripts.
- **Actual:** the server's relative fallback was resolved from the server workspace working directory, producing `apps/server/apps/server/data/household.json`. That ignored local file existed and contained a saved watchlist entry.
- **Workaround:** resolve the default relative to the server module so development and compiled startup share one path. The existing file was left untouched and copied, only because the destination was absent, to the corrected path; both paths are ignored as local data. `SCENEMATE_DATA_FILE` remains an explicit override.
- **Developer-tool feedback:** startup diagnostics should print the effective local data path, and local-data ignore rules should cover known workspace-relative mistakes without hiding other source fixtures.

## 9. MCP accepted arbitrary browser origins

- **Expected:** a local browser client should reach MCP through the documented same-origin Vite proxy, while requests from unrelated web origins are rejected.
- **Actual:** the HTTP boundary forwarded every `Origin` to the SDK transport without checking it. The loopback bind limited exposure but did not enforce the intended browser-origin boundary.
- **Workaround:** validate exact `localhost` and `127.0.0.1` Vite origins before MCP handling, continue accepting native MCP requests without `Origin`, and test accepted, rejected, uninitialized, and terminated-session cases. The allowlist follows the configured local web port; the server remains loopback-only.
- **Developer-tool feedback:** local server scaffolds should make Origin policy explicit and include cross-origin and session-lifecycle protocol tests by default.

## 10. Short theme words could dominate soft relevance

- **Expected:** a generic request such as “the and a” should not earn catalog-theme points solely because those words occur frequently in titles or synopses.
- **Actual:** tokenization compared every exact token, including articles and conjunctions, so filler words could inflate the theme component. Exact matching already avoided partial-word matches.
- **Workaround:** ignore a small conventional stopword set and retain whole-token matching. Tests cover stopwords, partial-word non-matches, and a complete meaningful token; scoring weights remain unchanged.
- **Developer-tool feedback:** ranking tests should include short, common input words as well as representative semantic terms to catch high-frequency token bias.

## 11. Browser verification ports were occupied by an existing development session

- **Expected:** Playwright should start its own isolated Vite and MCP services for its temporary household-state fixture.
- **Actual:** the first final run hit active Node/Vite listeners on the default ports and read their saved `Paper Comet` entry instead of the test's empty watchlist, failing two assertions. The tests stopped before any mutation. The intended server isolation did not prevent this collision.
- **Workaround:** leave those processes untouched and default Playwright to separate ports 5174/3002, with a unique temporary household file. The complete browser suite then passed.
- **Developer-tool feedback:** test runners should verify that the page and API ports belong to the process started for the test and should never silently use a developer server when persistence state is part of the fixture.
