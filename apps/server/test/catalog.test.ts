import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogTitles, searchCatalog } from "@scene-mate/shared";

test("catalog has stable, distinct titles with complete suitability and access details", () => {
  assert.ok(catalogTitles.length >= 8);
  assert.equal(new Set(catalogTitles.map((title) => title.id)).size, catalogTitles.length);
  for (const title of catalogTitles) {
    assert.ok(title.title.length > 0);
    assert.ok(title.synopsis.length > 0);
    assert.ok(title.genres.length > 0);
    assert.ok(title.durationMinutes > 0);
    assert.ok(title.ageRating);
    assert.equal(typeof title.captionsAvailable, "boolean");
    assert.equal(typeof title.audioDescriptionAvailable, "boolean");
  }
});

test("keyword filtering finds the previously-missed stars query deterministically", () => {
  assert.deepEqual(
    searchCatalog({ query: "stars" }).map((title) => title.id),
    ["the-last-lantern", "paper-comet"],
  );
});

test("duration, caption, and audio-description filters are applied together", () => {
  const results = searchCatalog({
    maxDurationMinutes: 45,
    captionsAvailable: true,
    audioDescriptionAvailable: true,
  });
  assert.deepEqual(
    results.map((title) => title.id),
    ["small-town-orbit", "moonlit-meadow"],
  );
  assert.ok(results.every((title) => title.durationMinutes <= 45));
});

test("availability filters can select titles with or without each accessibility option", () => {
  assert.deepEqual(
    searchCatalog({ captionsAvailable: false }).map((title) => title.id),
    ["borrowed-summer", "copper-sky"],
  );
  assert.deepEqual(
    searchCatalog({ audioDescriptionAvailable: false }).map((title) => title.id),
    ["the-last-lantern", "borrowed-summer", "blue-hour-club", "paper-comet"],
  );
});

test("age-suitability filtering excludes titles above the requested rating", () => {
  const results = searchCatalog({ maxAgeRating: "G" });
  assert.ok(results.length > 0);
  assert.ok(results.every((title) => title.ageRating === "G"));
});

test("valid searches with no matches return an empty list", () => {
  assert.deepEqual(searchCatalog({ query: "unicorns" }), []);
});

test("malformed and unknown search filters are rejected", () => {
  assert.throws(() => searchCatalog({ genre: "Documentary" } as never), /Invalid option/);
  assert.throws(() => searchCatalog({ maxDurationMinutes: 0 }), /Too small/);
  assert.throws(() => searchCatalog({ captionsAvailable: "yes" } as never), /expected boolean/i);
  assert.throws(() => searchCatalog({ unsupportedFilter: true } as never), /Unrecognized key/);
});
