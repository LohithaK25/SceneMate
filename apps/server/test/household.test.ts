import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { defaultHouseholdPreferences } from "@scene-mate/shared";
import { HouseholdStore } from "../src/household.js";

async function withStore(
  run: (store: HouseholdStore, filePath: string) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), "scen-mate-"));
  const filePath = join(directory, "nested", "household.json");
  try {
    await run(new HouseholdStore(filePath), filePath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("ordinary preference and watchlist reads do not create or rewrite saved state", async () => {
  await withStore(async (store, filePath) => {
    const initial = await store.getState();
    assert.deepEqual(initial.preferences, {
      maxAgeRating: "PG",
      captionsRequired: true,
      audioDescriptionRequired: false,
      preferredGenres: ["Family"],
      participantProfiles: defaultHouseholdPreferences.participantProfiles,
    });
    assert.deepEqual(initial.watchlistIds, []);
    await assert.rejects(readFile(filePath), { code: "ENOENT" });

    const saved = await store.updatePreferences({ maxAgeRating: "G" });
    const beforeRead = await readFile(filePath, "utf8");
    assert.deepEqual(await store.getPreferences(), saved.preferences);
    assert.deepEqual(await store.getWatchlistIds(), []);
    assert.equal(await readFile(filePath, "utf8"), beforeRead);
  });
});

test("preference changes and watchlist additions survive new store instances", async () => {
  await withStore(async (_store, filePath) => {
    const firstProcessStore = new HouseholdStore(filePath);
    await firstProcessStore.updatePreferences({
      maxAgeRating: "G",
      audioDescriptionRequired: true,
      participantProfiles: [
        {
          ...defaultHouseholdPreferences.participantProfiles[0]!,
          preferredGenres: ["Comedy"],
          source: "user",
        },
      ],
    });
    const { addedIds } = await firstProcessStore.createWatchlist({
      titleIds: ["moonlit-meadow", "small-town-orbit"],
    });
    assert.deepEqual(addedIds, ["moonlit-meadow", "small-town-orbit"]);

    const restartedStore = new HouseholdStore(filePath);
    assert.deepEqual(await restartedStore.getPreferences(), {
      maxAgeRating: "G",
      captionsRequired: true,
      audioDescriptionRequired: true,
      preferredGenres: ["Family"],
      participantProfiles: [
        {
          ...defaultHouseholdPreferences.participantProfiles[0]!,
          preferredGenres: ["Comedy"],
          source: "user",
        },
      ],
    });
    assert.deepEqual(await restartedStore.getWatchlistIds(), [
      "moonlit-meadow",
      "small-town-orbit",
    ]);
  });
});

test("watchlist additions are unique and unknown IDs do not mutate state", async () => {
  await withStore(async (store) => {
    await store.createWatchlist({ titleIds: ["moonlit-meadow"] });
    const repeated = await store.createWatchlist({
      titleIds: ["moonlit-meadow", "moonlit-meadow"],
    });
    assert.deepEqual(repeated.addedIds, []);
    assert.deepEqual(repeated.state.watchlistIds, ["moonlit-meadow"]);
    await assert.rejects(
      store.createWatchlist({ titleIds: ["not-a-title"] }),
      /Unknown catalog title ID/,
    );
    assert.deepEqual(await store.getWatchlistIds(), ["moonlit-meadow"]);
  });
});

test("watchlist removals deduplicate IDs, ignore absent known titles, and preserve other state", async () => {
  await withStore(async (_store, filePath) => {
    const store = new HouseholdStore(filePath);
    await store.updatePreferences({ maxAgeRating: "G" });
    await store.createWatchlist({ titleIds: ["moonlit-meadow", "small-town-orbit"] });

    const removed = await store.removeFromWatchlist({
      titleIds: ["moonlit-meadow", "moonlit-meadow"],
    });
    assert.deepEqual(removed.removedIds, ["moonlit-meadow"]);
    assert.deepEqual(removed.state.watchlistIds, ["small-town-orbit"]);
    assert.equal(removed.state.preferences.maxAgeRating, "G");

    const alreadyRemoved = await store.removeFromWatchlist({ titleIds: ["moonlit-meadow"] });
    assert.deepEqual(alreadyRemoved.removedIds, []);
    assert.deepEqual(alreadyRemoved.state.watchlistIds, ["small-town-orbit"]);

    await assert.rejects(
      store.removeFromWatchlist({ titleIds: ["small-town-orbit", "not-a-title"] }),
      /Unknown catalog title ID/,
    );
    assert.deepEqual(await store.getWatchlistIds(), ["small-town-orbit"]);

    const restartedStore = new HouseholdStore(filePath);
    assert.deepEqual(await restartedStore.getWatchlistIds(), ["small-town-orbit"]);
    assert.equal((await restartedStore.getPreferences()).maxAgeRating, "G");
  });
});

test("malformed saved state fails safely without being overwritten", async () => {
  await withStore(async (store, filePath) => {
    const malformed = "{this is not household JSON";
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, malformed, "utf8");
    await assert.rejects(store.getPreferences(), /invalid JSON/);
    await assert.rejects(store.updatePreferences({ maxAgeRating: "G" }), /invalid JSON/);
    assert.equal(await readFile(filePath, "utf8"), malformed);
  });
});

test("invalid preference updates are rejected without changing saved preferences", async () => {
  await withStore(async (store) => {
    await assert.rejects(store.updatePreferences({ maxAgeRating: "TV-MA" }), /Invalid option/);
    await assert.rejects(store.updatePreferences({}), /At least one preference/);
    const profile = defaultHouseholdPreferences.participantProfiles[0]!;
    await assert.rejects(
      store.updatePreferences({
        participantProfiles: [profile, { ...profile, name: "Duplicate ID" }],
      }),
      /Participant profile IDs must be unique/,
    );
    assert.deepEqual(await store.getPreferences(), {
      maxAgeRating: "PG",
      captionsRequired: true,
      audioDescriptionRequired: false,
      preferredGenres: ["Family"],
      participantProfiles: defaultHouseholdPreferences.participantProfiles,
    });
  });
});

test("unavailable storage surfaces an error instead of returning defaults or losing writes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "scen-mate-storage-"));
  const blockedPath = join(directory, "household.json");
  const store = new HouseholdStore(blockedPath);
  try {
    await mkdir(blockedPath);
    await assert.rejects(store.getPreferences());
    await assert.rejects(store.updatePreferences({ maxAgeRating: "G" }));
    await assert.rejects(store.removeFromWatchlist({ titleIds: ["paper-comet"] }));
    assert.deepEqual(await readdir(blockedPath), []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("concurrent mutations serialize and preserve every update", async () => {
  await withStore(async (store) => {
    await Promise.all([
      store.updatePreferences({ maxAgeRating: "G" }),
      store.createWatchlist({ titleIds: ["moonlit-meadow"] }),
      store.createWatchlist({ titleIds: ["small-town-orbit"] }),
    ]);
    assert.deepEqual(await store.getPreferences(), {
      maxAgeRating: "G",
      captionsRequired: true,
      audioDescriptionRequired: false,
      preferredGenres: ["Family"],
      participantProfiles: defaultHouseholdPreferences.participantProfiles,
    });
    assert.deepEqual(await store.getWatchlistIds(), [
      "moonlit-meadow",
      "small-town-orbit",
    ]);
  });
});
