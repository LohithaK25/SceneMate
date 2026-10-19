import { expect, test } from "@playwright/test";
import { rm } from "node:fs/promises";

test("shared viewing Harmony flow ranks, compares, confirms, and persists over MCP", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toBeVisible();
  await expect(page.getByText("recommend_viewing ready")).toBeVisible();

  await page.getByLabel("Keyword").fill("stars");
  await page.getByRole("button", { name: "Find a watch" }).click();
  await expect(page.getByRole("heading", { name: "Paper Comet" })).toBeVisible();
  await expect(page.locator(".match-reason")).toContainText("45-minute limit");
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
  await expect(page.locator(".harmony-card").first()).toContainText("Participant average");
  await expect(page.locator(".harmony-card").first()).toContainText("Weakest participant");
  await expect(page.locator(".harmony-card").first()).toContainText("Why this fits");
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

  const compareOptions = page.getByLabel("Compare this title");
  await compareOptions.nth(0).check();
  await compareOptions.nth(1).check();
  await expect(page.getByRole("heading", { name: "Compare your two picks" })).toBeVisible();
  await expect(page.locator(".comparison-table-wrap table")).toContainText("Consensus breakdown");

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

test("shows a useful error when the MCP endpoint is unavailable", async ({ page }) => {
  await page.route("**/mcp", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText(/fetch|network|connection/i);
  await expect(page.getByRole("status").filter({ hasText: "MCP connected" })).toHaveCount(0);
});

test.afterAll(async () => {
  const stateFile = process.env.SCENEMATE_TEST_STATE_FILE;
  if (stateFile) await rm(stateFile, { force: true });
});
