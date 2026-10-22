import { z } from "zod";
import {
  ageRatingRank,
  ageRatingSchema,
  catalogTitleSchema,
  catalogTitles,
  genreSchema,
  householdPreferencesSchema,
  type CatalogTitle,
  type HouseholdPreferences,
  type ParticipantProfile,
} from "./catalog.js";

export const recommendViewingInputSchema = z
  .object({
    availableMinutes: z.number().int().min(1).max(600),
    targetMinutes: z.number().int().min(1).max(600).optional(),
    maxAgeRating: ageRatingSchema.optional(),
    captionsRequired: z.boolean().optional(),
    audioDescriptionRequired: z.boolean().optional(),
    preferredGenres: z
      .array(genreSchema)
      .max(9)
      .refine((value) => new Set(value).size === value.length, {
        message: "Preferred genres must not contain duplicates.",
      })
      .optional(),
    theme: z.string().trim().max(100).optional().default(""),
    query: z.string().trim().max(100).optional(),
    limit: z.number().int().min(1).max(10).optional().default(5),
  })
  .strict()
  .superRefine((input, context) => {
    if (input.targetMinutes !== undefined && input.targetMinutes > input.availableMinutes) {
      context.addIssue({
        code: "custom",
        path: ["targetMinutes"],
        message: "Target duration must not exceed available viewing time.",
      });
    }
    if (input.theme && input.query?.trim() && input.theme !== input.query.trim()) {
      context.addIssue({
        code: "custom",
        path: ["query"],
        message: "Use either theme or the legacy query field, not both.",
      });
    }
  });

export type RecommendViewingInput = z.input<typeof recommendViewingInputSchema>;

export const participantFitSchema = z.object({
  participantId: z.string(),
  name: z.string(),
  source: z.enum(["demo", "user", "household"]),
  fit: z.number().int().min(0).max(100),
  matchedGenres: z.array(genreSchema),
  unmetGenres: z.array(genreSchema),
});

export const harmonyBreakdownSchema = z.object({
  participantAggregate: z.number().int().min(0).max(30),
  weakestParticipant: z.number().int().min(0).max(35),
  participantCoverage: z.number().int().min(0).max(15),
  sharedPreferenceFit: z.number().int().min(0).max(10),
  themeRelevance: z.number().int().min(0).max(5),
  targetTimeFit: z.number().int().min(0).max(5),
  total: z.number().int().min(0).max(100),
});

export const harmonyCandidateSchema = z.object({
  title: catalogTitleSchema,
  score: z.number().int().min(0).max(100),
  breakdown: harmonyBreakdownSchema,
  participantFits: z.array(participantFitSchema),
  participantsCovered: z.number().int().min(0),
  participantCount: z.number().int().min(0),
  satisfiedConstraints: z.array(z.string()),
  reasons: z.array(z.string()),
  tradeoffs: z.array(z.string()),
  alternativeFor: z.array(z.string()),
});

export const harmonyExclusionSchema = z.object({
  title: catalogTitleSchema,
  reasons: z.array(z.string()),
});

export const recommendViewingOutputSchema = z.object({
  formula: z.string(),
  appliedConstraints: z.object({
    availableMinutes: z.number().int(),
    targetMinutes: z.number().int().nullable(),
    maxAgeRating: ageRatingSchema,
    captionsRequired: z.boolean(),
    audioDescriptionRequired: z.boolean(),
    preferredGenres: z.array(genreSchema),
    theme: z.string(),
  }),
  recommendations: z.array(harmonyCandidateSchema),
  exclusions: z.array(harmonyExclusionSchema),
  explanation: z.string(),
});

export type HarmonyCandidate = z.infer<typeof harmonyCandidateSchema>;
export type HarmonyRecommendation = z.infer<typeof recommendViewingOutputSchema>;

export const HARMONY_FORMULA =
  "Consensus score (0-100) = mean participant genre fit × 30% + weakest participant fit × 35% + participant coverage × 15% + shared-household genre fit × 10% + theme relevance × 5% + target-duration fit × 5%. Participant fit is the percentage of each stated genre list matched. Coverage is the share of profiles with at least one genre match. Theme relevance is the share of non-stopword theme tokens found as complete words in title, synopsis, or genres. Target-duration fit is max(0, 1 - |runtime - target| / target) × 5; it is zero without a target. Duration, verified age limit, and required accessibility are hard exclusions. This deterministic metadata heuristic is not a prediction of enjoyment.";

const themeStopWords = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by", "for", "from",
  "in", "into", "is", "it", "its", "of", "on", "or", "that", "the", "their",
  "this", "to", "was", "were", "with",
]);

export function recommendViewing(
  input: RecommendViewingInput,
  preferences: HouseholdPreferences,
  titles: readonly CatalogTitle[] = catalogTitles,
): HarmonyRecommendation {
  const request = recommendViewingInputSchema.parse(input);
  const household = householdPreferencesSchema.parse(preferences);
  const maxAgeRating =
    request.maxAgeRating &&
    ageRatingRank[request.maxAgeRating] < ageRatingRank[household.maxAgeRating]
      ? request.maxAgeRating
      : household.maxAgeRating;
  const captionsRequired = household.captionsRequired || request.captionsRequired === true;
  const audioDescriptionRequired =
    household.audioDescriptionRequired || request.audioDescriptionRequired === true;
  const preferredGenres = request.preferredGenres ?? household.preferredGenres;
  const theme = (request.theme || request.query || "").trim();
  const themeTokens = tokenize(theme);
  const profiles: readonly (ParticipantProfile | {
    id: string;
    name: string;
    preferredGenres: readonly (typeof preferredGenres)[number][];
    source: "household";
  })[] =
    household.participantProfiles.length > 0
      ? household.participantProfiles
      : preferredGenres.length > 0
        ? [{ id: "household-shared", name: "Household preferences", preferredGenres, source: "household" }]
        : [];
  const appliedConstraints = {
    availableMinutes: request.availableMinutes,
    targetMinutes: request.targetMinutes ?? null,
    maxAgeRating,
    captionsRequired,
    audioDescriptionRequired,
    preferredGenres,
    theme,
  };
  const recommendations: HarmonyCandidate[] = [];
  const exclusions: Array<{ title: ReturnType<typeof toHarmonyCatalogTitle>; reasons: string[] }> = [];

  for (const item of titles) {
    const title = toHarmonyCatalogTitle(item);
    const exclusionReasons: string[] = [];
    if (item.durationMinutes > request.availableMinutes) {
      exclusionReasons.push(
        `${item.durationMinutes} minutes exceeds the ${request.availableMinutes}-minute limit`,
      );
    }
    if (item.ageRating === null) {
      exclusionReasons.push("age suitability is not verified in the catalog");
    } else if (ageRatingRank[item.ageRating] > ageRatingRank[maxAgeRating]) {
      exclusionReasons.push(`${item.ageRating} exceeds the ${maxAgeRating} household limit`);
    }
    if (captionsRequired && item.captionsAvailable !== true) {
      exclusionReasons.push(
        item.captionsAvailable === false
          ? "required captions are unavailable"
          : "caption availability is not verified in the catalog",
      );
    }
    if (audioDescriptionRequired && item.audioDescriptionAvailable !== true) {
      exclusionReasons.push(
        item.audioDescriptionAvailable === false
          ? "required audio description is unavailable"
          : "audio-description availability is not verified in the catalog",
      );
    }
    if (exclusionReasons.length > 0) {
      exclusions.push({ title, reasons: exclusionReasons });
      continue;
    }

    const participantFits = profiles.map((profile) => {
      const matchedGenres = item.genres.filter((genre) => profile.preferredGenres.includes(genre));
      const fit = Math.round((100 * matchedGenres.length) / profile.preferredGenres.length);
      return {
        participantId: profile.id,
        name: profile.name,
        source: profile.source,
        fit,
        matchedGenres,
        unmetGenres: profile.preferredGenres.filter((genre) => !item.genres.includes(genre)),
      };
    });
    const meanParticipantFit =
      participantFits.length === 0
        ? 0
        : participantFits.reduce((sum, profile) => sum + profile.fit, 0) / participantFits.length;
    const weakestParticipantFit =
      participantFits.length === 0
        ? 0
        : Math.min(...participantFits.map((profile) => profile.fit));
    const participantsCovered = participantFits.filter((profile) => profile.fit > 0).length;
    const participantAggregate = Math.round(meanParticipantFit * 0.3);
    const weakestParticipant = Math.round(weakestParticipantFit * 0.35);
    const participantCoverage =
      participantFits.length === 0
        ? 0
        : Math.round((15 * participantsCovered) / participantFits.length);
    const matchedSharedGenres = item.genres.filter((genre) => preferredGenres.includes(genre));
    const sharedPreferenceFit =
      preferredGenres.length === 0
        ? 0
        : Math.round((10 * matchedSharedGenres.length) / preferredGenres.length);
    const titleTokens = new Set(tokenize(`${item.title} ${item.synopsis} ${item.genres.join(" ")}`));
    const matchedThemeTokens = themeTokens.filter((token) => titleTokens.has(token));
    const themeRelevance =
      themeTokens.length === 0
        ? 0
        : Math.round((5 * matchedThemeTokens.length) / themeTokens.length);
    const targetTimeFit =
      request.targetMinutes === undefined
        ? 0
        : Math.round(
            5 *
              Math.max(
                0,
                1 - Math.abs(item.durationMinutes - request.targetMinutes) / request.targetMinutes,
              ),
          );
    const breakdown = {
      participantAggregate,
      weakestParticipant,
      participantCoverage,
      sharedPreferenceFit,
      themeRelevance,
      targetTimeFit,
      total:
        participantAggregate +
        weakestParticipant +
        participantCoverage +
        sharedPreferenceFit +
        themeRelevance +
        targetTimeFit,
    };
    const alternativeFor = participantFits
      .filter((profile) => profile.fit === 0)
      .map((profile) => profile.name);
    const satisfiedConstraints = [
      `Fits within ${request.availableMinutes} minutes (${item.durationMinutes} min)`,
      `Verified age rating ${item.ageRating} is within ${maxAgeRating}`,
      ...(captionsRequired ? ["Required captions are verified available"] : []),
      ...(audioDescriptionRequired ? ["Required audio description is verified available"] : []),
    ];
    const reasons = [
      `Average stated participant genre fit ${Math.round(meanParticipantFit)}% (+${participantAggregate}/30)`,
      `Weakest stated participant fit ${Math.round(weakestParticipantFit)}% (+${weakestParticipant}/35)`,
      `Satisfies at least one stated genre for ${participantsCovered}/${participantFits.length} participants (+${participantCoverage}/15)`,
      ...(matchedSharedGenres.length > 0
        ? [`Matches shared ${matchedSharedGenres.join(", ")} preferences (+${sharedPreferenceFit}/10)`]
        : preferredGenres.length > 0
          ? ["No shared household genre match"]
          : []),
      ...(themeTokens.length > 0
        ? [`Matches ${matchedThemeTokens.length}/${themeTokens.length} theme terms (+${themeRelevance}/5)`]
        : []),
      ...(request.targetMinutes !== undefined
        ? [`${item.durationMinutes} minutes is ${Math.abs(item.durationMinutes - request.targetMinutes)} from the ${request.targetMinutes}-minute target (+${targetTimeFit}/5)`]
        : ["No target duration supplied; runtime earns no preference points"]),
    ];
    const tradeoffs = [
      ...participantFits
        .filter((profile) => profile.unmetGenres.length > 0)
        .map((profile) => `${profile.name} preference not matched: ${profile.unmetGenres.join(", ")}`),
      ...(themeTokens.length > 0 && matchedThemeTokens.length === 0
        ? [`Theme not directly reflected in title, synopsis, or genres: ${theme}`]
        : []),
      ...(item.captionsAvailable === null && !captionsRequired
        ? ["Caption availability is not verified"]
        : []),
      ...(item.audioDescriptionAvailable === null && !audioDescriptionRequired
        ? ["Audio-description availability is not verified"]
        : []),
    ];
    recommendations.push({
      title,
      score: breakdown.total,
      breakdown,
      participantFits,
      participantsCovered,
      participantCount: participantFits.length,
      satisfiedConstraints,
      reasons,
      tradeoffs,
      alternativeFor,
    });
  }

  recommendations.sort(
    (left, right) =>
      right.score - left.score ||
      (left.title.id < right.title.id ? -1 : left.title.id > right.title.id ? 1 : 0),
  );
  const limitedRecommendations = recommendations.slice(0, request.limit);
  const explanation =
    limitedRecommendations.length === 0
      ? "No title meets every hard requirement. Check exclusions for unverified age or accessibility metadata, or consider more time; scores cannot override safety or accessibility requirements."
      : `${limitedRecommendations.length} eligible title${limitedRecommendations.length === 1 ? "" : "s"} ranked by a consensus score that balances average preference fit with the weakest stated participant's fit. Themes are soft relevance signals; hard requirements are screened separately. The score is not a prediction of enjoyment. ${exclusions.length} title${exclusions.length === 1 ? " was" : "s were"} excluded before ranking.`;

  return recommendViewingOutputSchema.parse({
    formula: HARMONY_FORMULA,
    appliedConstraints,
    recommendations: limitedRecommendations,
    exclusions,
    explanation,
  });
}

function tokenize(value: string): string[] {
  return (value.toLocaleLowerCase("en-US").match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((token) => !themeStopWords.has(token));
}

function toHarmonyCatalogTitle(title: CatalogTitle) {
  return {
    ...title,
    genres: [...title.genres],
    genre: title.genres[0]!,
    description: title.synopsis,
  };
}
