import assert from "node:assert/strict";
import { test } from "node:test";
import {
  catalogTitles,
  defaultHouseholdPreferences,
  type CatalogTitle,
  type HouseholdPreferences,
} from "@scene-mate/shared";
import { recommendViewing, recommendViewingInputSchema } from "@scene-mate/shared/harmony";

const household: HouseholdPreferences = {
  ...defaultHouseholdPreferences,
  maxAgeRating: "PG",
  captionsRequired: true,
  audioDescriptionRequired: false,
  preferredGenres: ["Family"],
  participantProfiles: [
    {
      id: "viewer-a",
      name: "Viewer A",
      preferredGenres: ["Family", "Comedy"],
      source: "user",
    },
    {
      id: "viewer-b",
      name: "Viewer B",
      preferredGenres: ["Science Fiction", "Mystery"],
      source: "user",
    },
  ],
};

test("consensus formula ranks the cross-profile compromise and explains every component", () => {
  const request = {
    availableMinutes: 45,
    targetMinutes: 45,
    theme: "lighthearted",
  };
  const first = recommendViewing(request, household);
  assert.deepEqual(first, recommendViewing(request, household));
  assert.equal(first.recommendations[0]?.title.id, "paper-comet");
  const compromise = first.recommendations[0]!;
  assert.equal(compromise.score, 63);
  assert.deepEqual(compromise.breakdown, {
    participantAggregate: 15,
    weakestParticipant: 18,
    participantCoverage: 15,
    sharedPreferenceFit: 10,
    themeRelevance: 0,
    targetTimeFit: 5,
    total: 63,
  });
  assert.equal(compromise.score, Object.entries(compromise.breakdown)
    .filter(([key]) => key !== "total")
    .reduce((sum, [, value]) => sum + value, 0));
  assert.equal(compromise.participantsCovered, 2);
  assert.equal(compromise.participantCount, 2);
  assert.match(compromise.reasons.join(" "), /Weakest stated participant fit 50%/);
  assert.match(compromise.reasons.join(" "), /2\/2 participants/);
  assert.match(first.formula, /weakest participant fit × 35%/);
  assert.match(first.explanation, /balances average preference fit with the weakest/);
});

test("a theme is a soft signal and does not exclude otherwise eligible titles", () => {
  const result = recommendViewing(
    { availableMinutes: 45, theme: "lighthearted", targetMinutes: 45 },
    household,
  );
  const paperComet = result.recommendations.find((candidate) => candidate.title.id === "paper-comet");
  const smallTown = result.recommendations.find((candidate) => candidate.title.id === "small-town-orbit");
  assert.ok(paperComet);
  assert.equal(paperComet.breakdown.themeRelevance, 0);
  assert.ok(paperComet.tradeoffs.some((tradeoff) => tradeoff.includes("Theme not directly reflected")));
  assert.equal(smallTown?.breakdown.themeRelevance, 5);
  assert.ok(!result.exclusions.some((entry) => entry.reasons.some((reason) => reason.includes("lighthearted"))));
  assert.equal(
    recommendViewing({ availableMinutes: 45, query: "lighthearted" }, household)
      .appliedConstraints.theme,
    "lighthearted",
  );
});

test("theme matching ignores common stopwords and does not match substrings", () => {
  const onlyStopwords = recommendViewing(
    { availableMinutes: 45, theme: "the and a" },
    household,
  );
  assert.ok(onlyStopwords.recommendations.every(
    (candidate) => candidate.breakdown.themeRelevance === 0,
  ));

  const partialWord = recommendViewing(
    { availableMinutes: 45, theme: "light" },
    household,
  );
  assert.ok(partialWord.recommendations.every(
    (candidate) => candidate.breakdown.themeRelevance === 0,
  ));

  const completeWord = recommendViewing(
    { availableMinutes: 45, theme: "lighthearted" },
    household,
  );
  assert.equal(
    completeWord.recommendations.find(({ title }) => title.id === "small-town-orbit")
      ?.breakdown.themeRelevance,
    5,
  );
});

test("runtime fit rewards closeness to a target, not longer titles", () => {
  const noProfiles = {
    ...household,
    preferredGenres: [],
    participantProfiles: [],
    captionsRequired: false,
  };
  const comparableTitles: CatalogTitle[] = [
    { ...catalogTitles[0]!, id: "at-target", durationMinutes: 60 },
    { ...catalogTitles[1]!, id: "too-long", durationMinutes: 100 },
    { ...catalogTitles[2]!, id: "shorter", durationMinutes: 30 },
  ];
  const withTarget = recommendViewing(
    { availableMinutes: 120, targetMinutes: 60 },
    noProfiles,
    comparableTitles,
  );
  const scores = new Map(withTarget.recommendations.map(({ title, breakdown }) => [title.id, breakdown.targetTimeFit]));
  assert.equal(scores.get("at-target"), 5);
  assert.equal(scores.get("too-long"), 2);
  assert.equal(scores.get("shorter"), 3);
  const withoutTarget = recommendViewing({ availableMinutes: 120 }, noProfiles, comparableTitles);
  assert.ok(withoutTarget.recommendations.every(({ breakdown }) => breakdown.targetTimeFit === 0));
  assert.throws(
    () => recommendViewingInputSchema.parse({ availableMinutes: 40, targetMinutes: 41 }),
    /Target duration must not exceed/,
  );
});

test("duration, age suitability, captions, and audio description are hard requirements", () => {
  const result = recommendViewing(
    {
      availableMinutes: 45,
      maxAgeRating: "R",
      captionsRequired: true,
      audioDescriptionRequired: true,
    },
    { ...household, maxAgeRating: "G", audioDescriptionRequired: true },
  );
  assert.ok(result.recommendations.every((candidate) =>
    candidate.title.durationMinutes <= 45 &&
    candidate.title.ageRating === "G" &&
    candidate.title.captionsAvailable === true &&
    candidate.title.audioDescriptionAvailable === true
  ));
  assert.equal(result.appliedConstraints.maxAgeRating, "G");
  assert.ok(result.exclusions.some(({ reasons }) => reasons.some((reason) => reason.includes("exceeds the 45-minute limit"))));
  assert.ok(result.exclusions.some(({ reasons }) => reasons.includes("required captions are unavailable")));
  assert.ok(result.exclusions.some(({ reasons }) => reasons.includes("required audio description is unavailable")));
});

test("unknown age or accessibility metadata never satisfies mandatory requirements", () => {
  const unknown: CatalogTitle[] = [
    { ...catalogTitles[2]!, id: "unknown-age", ageRating: null },
    { ...catalogTitles[2]!, id: "unknown-captions", captionsAvailable: null },
    { ...catalogTitles[2]!, id: "unknown-audio", audioDescriptionAvailable: null },
  ];
  const result = recommendViewing(
    {
      availableMinutes: 45,
      captionsRequired: true,
      audioDescriptionRequired: true,
    },
    { ...household, audioDescriptionRequired: false },
    unknown,
  );
  assert.equal(result.recommendations.length, 0);
  assert.ok(result.exclusions.some(({ reasons }) => reasons.includes("age suitability is not verified in the catalog")));
  assert.ok(result.exclusions.some(({ reasons }) => reasons.includes("caption availability is not verified in the catalog")));
  assert.ok(result.exclusions.some(({ reasons }) => reasons.includes("audio-description availability is not verified in the catalog")));
});

test("unknown optional accessibility remains a disclosed uncertainty", () => {
  const result = recommendViewing(
    { availableMinutes: 45 },
    { ...household, captionsRequired: false },
    [{ ...catalogTitles[2]!, captionsAvailable: null }],
  );
  assert.equal(result.recommendations.length, 1);
  assert.ok(result.recommendations[0]?.tradeoffs.includes("Caption availability is not verified"));
});

test("participant coverage and participant edits change consensus scores deterministically", () => {
  const bothMatch = recommendViewing(
    { availableMinutes: 45 },
    household,
  ).recommendations.find((candidate) => candidate.title.id === "paper-comet")!;
  const changedGroup = recommendViewing(
    { availableMinutes: 45 },
    {
      ...household,
      participantProfiles: household.participantProfiles.map((profile) => ({
        ...profile,
        preferredGenres: ["Drama"],
      })),
    },
  ).recommendations.find((candidate) => candidate.title.id === "paper-comet")!;
  assert.equal(bothMatch.participantsCovered, 2);
  assert.equal(changedGroup.participantsCovered, 0);
  assert.ok(changedGroup.score < bothMatch.score);
  assert.deepEqual(changedGroup.alternativeFor, ["Viewer A", "Viewer B"]);
});

test("ties use locale-independent stable catalog ID ordering", () => {
  const matching: CatalogTitle[] = [
    { ...catalogTitles[2]!, id: "zeta" },
    { ...catalogTitles[2]!, id: "alpha" },
  ];
  const result = recommendViewing(
    { availableMinutes: 45 },
    { ...household, participantProfiles: [] },
    matching,
  );
  assert.deepEqual(result.recommendations.map(({ title }) => title.id), ["alpha", "zeta"]);
});

test("empty eligible result explains exclusions and malformed requests are rejected", () => {
  const result = recommendViewing(
    { availableMinutes: 30, captionsRequired: true, audioDescriptionRequired: true },
    household,
  );
  assert.equal(result.recommendations.length, 0);
  assert.ok(result.exclusions.length > 0);
  assert.match(result.explanation, /No title meets every hard requirement/);
  assert.throws(() => recommendViewingInputSchema.parse({ availableMinutes: 0 }));
  assert.throws(
    () => recommendViewingInputSchema.parse({ availableMinutes: 45, unknownConstraint: true }),
    /Unrecognized key/,
  );
  assert.throws(
    () => recommendViewingInputSchema.parse({ availableMinutes: 45, theme: "joy", query: "thriller" }),
    /Use either theme or the legacy query field/,
  );
});
