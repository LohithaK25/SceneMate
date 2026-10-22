import { expect, test } from "@playwright/test";
import { rm } from "node:fs/promises";

async function resetTestState(): Promise<void> {
  const stateFile = process.env.SCENEMATE_TEST_STATE_FILE;
  if (!stateFile) throw new Error("The isolated Playwright state file was not configured.");
  await rm(stateFile, { force: true });
}

test("recommendations work with an empty watchlist and report/recover from a failed MCP call", async ({ page }) => {
  await resetTestState();
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find our best fit" })).toBeEnabled();
  await expect(page.getByRole("heading", { name: "Your household watchlist" })).toBeVisible();
  await expect(page.locator(".watchlist-section .empty-state")).toContainText("watchlist is ready");
  await expect(page.locator(".group-profiles")).toContainText("Demo");

  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.getByRole("heading", { name: "3 eligible recommendations" })).toBeVisible();
  await expect(page.locator(".harmony-card").first().locator("h4")).toHaveText("Paper Comet");
  await page.getByLabel("Target duration (minutes)").fill("46");
  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.getByRole("heading", { name: "Recommendation request failed" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Target duration must not exceed available viewing time");
  await page.getByLabel("Available time (minutes)").fill("1");
  await page.getByLabel("Target duration (minutes)").fill("1");
  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.getByRole("heading", { name: "0 eligible recommendations" })).toBeVisible();
  await expect(page.locator(".harmony-results .empty-state")).toContainText("No title meets every hard requirement");
  await page.getByLabel("Available time (minutes)").fill("45");
  await page.getByLabel("Target duration (minutes)").fill("45");
  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.getByRole("heading", { name: "3 eligible recommendations" })).toBeVisible();
  await page.locator(".activity-disclosure > summary").click();

  let recommendationCallSeen = false;
  await page.route("**/mcp", async (route) => {
    const body = route.request().postData();
    const message = body ? JSON.parse(body) as {
      method?: string;
      params?: { name?: string };
    } : {};
    if (message.method === "tools/call" && message.params?.name === "recommend_viewing") {
      recommendationCallSeen = true;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.getByRole("heading", { name: "Recommendation request failed" })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/Cannot reach the SceneMate MCP server/);
  await expect(page.getByRole("status").filter({ hasText: "MCP disconnected" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find our best fit" })).toBeDisabled();
  await expect(page.locator(".activity-entry").filter({ hasText: "recommend_viewing" }).first())
    .toContainText("error");
  expect(recommendationCallSeen).toBe(true);

  await page.unroute("**/mcp");
  await page.getByRole("button", { name: "Reload to reconnect" }).click();
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find our best fit" })).toBeEnabled();
  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.getByRole("heading", { name: "3 eligible recommendations" })).toBeVisible();
  await expect(page.locator(".harmony-card").first().locator("h4")).toHaveText("Paper Comet");
  await expect(page.locator(".watchlist-section .empty-state")).toContainText("watchlist is ready");
  await page.locator(".activity-disclosure > summary").click();
  const recoveredCall = page.locator(".activity-entry").filter({ hasText: "recommend_viewing" }).first();
  await recoveredCall.locator("summary").click();
  await expect(recoveredCall.locator("pre").nth(1)).toContainText("structuredContent");

  const firstRecommendation = page.locator(".harmony-card").first();
  const title = await firstRecommendation.locator("h4").innerText();
  await firstRecommendation.getByRole("button", { name: "Review watchlist addition" }).click();
  const confirmation = page.locator(".confirmation-panel");
  await expect(confirmation.getByRole("heading", {
    name: "Add these titles to your household watchlist?",
  })).toBeVisible();
  await expect(confirmation).toContainText(title);
  await expect(page.locator(".activity-entry").filter({ hasText: "create_watchlist" })).toHaveCount(0);
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".watchlist-section .empty-state")).toContainText("watchlist is ready");
});

test("shared viewing Harmony flow ranks, compares, confirms, and persists over MCP", async ({ page }) => {
  await resetTestState();
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();

  await page.locator(".catalog-disclosure > summary").click();
  await page.getByLabel("Keyword").fill("stars");
  await page.getByRole("button", { name: "Find a watch" }).click();
  await expect(page.getByRole("heading", { name: "Paper Comet" })).toBeVisible();
  await expect(page.locator(".match-reason")).toContainText("45-minute limit");
  await page.locator(".activity-disclosure > summary").click();
  const searchActivity = page.locator(".activity-entry").filter({ hasText: "search_catalog" }).first();
  await searchActivity.locator("summary").click();
  await expect(searchActivity.locator("pre").nth(1)).toContainText("Paper Comet");

  await page.getByLabel("Available time (minutes)").fill("45");
  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.getByRole("heading", { name: "3 eligible recommendations" })).toBeVisible();
  await expect(page.locator(".harmony-card").first().locator("h4")).toHaveText("Paper Comet");
  await expect(page.locator(".harmony-card").first().locator(".compatibility-score")).toHaveAttribute(
    "aria-label",
    /Harmony consensus score \d+ out of 100/,
  );
  await expect(page.locator(".harmony-card").first()).toContainText("Stated genre fit: 2/2");
  const fitDetails = page.locator(".harmony-card").first().locator(".fit-details");
  await fitDetails.locator("summary").click();
  await expect(fitDetails).toContainText("Weakest stated participant");
  const scoreDetails = page.locator(".harmony-card").first().locator(".score-breakdown-details");
  await scoreDetails.locator("summary").click();
  await expect(scoreDetails).toContainText("Participant average");
  await expect(scoreDetails).toContainText("Weakest participant");
  const recommendation = page.locator(".activity-entry").filter({ hasText: "recommend_viewing" }).first();
  await recommendation.locator("summary").click();
  const recommendationOutput = JSON.parse(
    await recommendation.locator("pre").nth(1).innerText(),
  ) as {
    structuredContent: {
      recommendations: Array<{ title: { title: string }; score: number }>;
    };
  };
  const firstCandidate = recommendationOutput.structuredContent.recommendations[0];
  expect(firstCandidate).toBeDefined();
  await expect(page.locator(".harmony-card").first().locator("h4")).toHaveText(
    firstCandidate!.title.title,
  );
  await expect(page.locator(".harmony-card").first().locator(".compatibility-score strong")).toHaveText(
    String(firstCandidate!.score),
  );

  const comparedTitles = await page.locator(".harmony-card h4").allTextContents();
  expect(comparedTitles).toHaveLength(3);
  const firstCard = page.locator(".harmony-card").nth(0);
  const secondCard = page.locator(".harmony-card").nth(1);
  await firstCard.getByRole("checkbox").check();
  await secondCard.getByRole("checkbox").check();
  await expect(page.getByRole("heading", { name: "Compare your two picks" })).toBeVisible();
  const comparison = page.locator(".comparison-table-wrap table");
  await expect(comparison).toContainText("Consensus breakdown");
  await expect(comparison).toContainText(comparedTitles[0]!);
  await expect(comparison).toContainText(comparedTitles[1]!);

  const selected = page.locator(".harmony-card").first();
  const selectedTitle = await selected.locator("h4").innerText();
  await selected.getByRole("button", { name: "Review watchlist addition" }).click();
  const confirmation = page.locator(".confirmation-panel");
  await expect(confirmation.getByRole("heading", { name: "Add these titles to your household watchlist?" })).toBeVisible();
  await expect(confirmation).toContainText(selectedTitle);
  const activityBeforeConfirmation = await page.locator(".activity-entry").count();
  await expect(page.locator(".activity-entry").filter({ hasText: "create_watchlist" })).toHaveCount(0);
  await confirmation.getByRole("button", { name: "Confirm and add" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added 1 title to the watchlist." })).toBeVisible();

  const mutation = page.locator(".activity-entry").filter({ hasText: "create_watchlist" }).first();
  await mutation.locator("summary").click();
  await expect(mutation.locator("pre").first()).toContainText(selectedTitle.toLowerCase().replaceAll(" ", "-"));
  await expect(mutation.locator("pre").nth(1)).toContainText("structuredContent");
  expect(await page.locator(".activity-entry").count()).toBeGreaterThan(activityBeforeConfirmation);

  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();
  await expect(page.locator(".saved-list")).toContainText(selectedTitle);
  await page.locator(".preferences-disclosure > summary").click();
  await expect(page.getByRole("combobox", { name: "Maximum age rating" })).toHaveValue("PG");

  const secondProfile = page.locator(".participant-draft").nth(1);
  await secondProfile.locator("label").filter({ hasText: "Family" }).locator("input").check();
  await page.getByRole("button", { name: "Review preference changes" }).click();
  const preferenceConfirmation = page.locator(".confirmation-panel");
  await expect(preferenceConfirmation).toContainText("Demo viewer B:");
  await preferenceConfirmation.getByRole("button", { name: "Confirm and save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Household preferences saved." })).toBeVisible();
  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.locator(".harmony-card").first().locator("h4")).toHaveText("Small Town Orbit");
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();
  await expect(
    page.locator(".participant-draft").nth(1).locator("label").filter({ hasText: "Family" }).locator("input"),
  ).toBeChecked();
  await page.getByRole("button", { name: "Find our best fit" }).click();
  await expect(page.locator(".harmony-card").first().locator("h4")).toHaveText("Small Town Orbit");

  await page.getByLabel("Your request or theme").fill("");
  await page.getByLabel("Available time (minutes)").fill("1");
  await page.getByLabel("Target duration (minutes)").fill("");
  await page.getByRole("button", { name: "Find our best fit" }).click();
  const noMatchResults = page.locator(".harmony-results");
  await expect(noMatchResults.getByText(/No title meets every hard requirement/)).toBeVisible();
  await expect(noMatchResults.getByText(/excluded by hard constraints/)).toBeVisible();
});

test("watchlist removal calls MCP and remains removed after reload", async ({ page }) => {
  await resetTestState();
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();

  await page.getByRole("button", { name: "Find our best fit" }).click();
  const selected = page.locator(".harmony-card").first();
  await expect(selected.locator("h4")).toBeVisible();
  const title = await selected.locator("h4").innerText();
  await selected
    .getByRole("button", { name: "Review watchlist addition" }).click();
  const addConfirmation = page.locator(".confirmation-panel");
  await expect(addConfirmation).toContainText(title);
  await addConfirmation.getByRole("button", { name: "Confirm and add" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added 1 title to the watchlist." }))
    .toBeVisible();
  await expect(page.locator(".saved-list")).toContainText(title);

  await page.route("**/mcp", async (route) => {
    const request = JSON.parse(route.request().postData() ?? "{}") as {
      id?: number | string;
      method?: string;
      params?: { name?: string };
    };
    if (request.method === "tools/call" && request.params?.name === "remove_from_watchlist") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          result: {
            isError: true,
            content: [{ type: "text", text: "Household state write failed; title was not removed." }],
          },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.getByRole("button", { name: `Remove ${title} from watchlist` }).click();
  await expect(page.getByRole("alert"))
    .toContainText("Household state write failed; title was not removed.");
  await expect(page.locator(".saved-list")).toContainText(title);
  await page.unroute("**/mcp");

  await page.getByRole("button", { name: `Remove ${title} from watchlist` }).click();
  await expect(page.getByRole("status").filter({
    hasText: "Removed 1 title from the watchlist.",
  })).toBeVisible();
  await expect(page.locator(".saved-list").getByText(title)).toHaveCount(0);

  await page.locator(".activity-disclosure > summary").click();
  const removal = page.locator(".activity-entry").filter({ hasText: "remove_from_watchlist" }).first();
  await removal.locator("summary").click();
  await expect(removal.locator("pre").nth(1)).toContainText("removedIds");
  await expect(removal.locator("pre").nth(1)).toContainText(title.toLowerCase().replaceAll(" ", "-"));

  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();
  await expect(page.locator(".saved-list").getByText(title)).toHaveCount(0);
});

test("shows a useful error when the MCP endpoint is unavailable", async ({ page }) => {
  await page.route("**/mcp", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(/fetch|network|connection|MCP server/i);
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toHaveCount(0);
});

test("primary demo controls remain keyboard reachable without mobile overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Find our best fit" })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  for (let index = 0; index < 8; index += 1) {
    await page.keyboard.press("Tab");
  }
  await expect(page.getByRole("button", { name: "Find our best fit" })).toBeFocused();
});

test.afterAll(async () => {
  const stateFile = process.env.SCENEMATE_TEST_STATE_FILE;
  if (stateFile) await rm(stateFile, { force: true });
});
