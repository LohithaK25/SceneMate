import { z } from "zod";

export const ageRatings = ["G", "PG", "PG-13", "R"] as const;
export const genres = [
  "Adventure",
  "Comedy",
  "Drama",
  "Family",
  "Fantasy",
  "Mystery",
  "Romance",
  "Science Fiction",
  "Western",
] as const;

export const ageRatingSchema = z.enum(ageRatings);
export const genreSchema = z.enum(genres);
export const ageRatingRank: Record<(typeof ageRatings)[number], number> = {
  G: 0,
  PG: 1,
  "PG-13": 2,
  R: 3,
};

export interface CatalogTitle {
  id: string;
  title: string;
  synopsis: string;
  genres: readonly (typeof genres)[number][];
  durationMinutes: number;
  ageRating: (typeof ageRatings)[number] | null;
  captionsAvailable: boolean | null;
  audioDescriptionAvailable: boolean | null;
}

export const catalogTitleSchema = z.object({
  id: z.string(),
  title: z.string(),
  synopsis: z.string(),
  genres: z.array(genreSchema),
  durationMinutes: z.number().int().positive(),
  ageRating: ageRatingSchema.nullable(),
  captionsAvailable: z.boolean().nullable(),
  audioDescriptionAvailable: z.boolean().nullable(),
  genre: genreSchema,
  description: z.string(),
});

export const searchCatalogInputSchema = z
  .object({
    query: z.string().trim().max(100).optional().default(""),
    genre: genreSchema.optional(),
    maxDurationMinutes: z.number().int().min(1).max(600).optional(),
    maxAgeRating: ageRatingSchema.optional(),
    captionsAvailable: z.boolean().optional(),
    audioDescriptionAvailable: z.boolean().optional(),
    limit: z.number().int().min(1).max(20).optional().default(10),
  })
  .strict();

export type SearchCatalogInput = z.input<typeof searchCatalogInputSchema>;
export type ParsedSearchCatalogInput = z.output<typeof searchCatalogInputSchema>;

export const searchCatalogOutputSchema = z.object({
  results: z.array(catalogTitleSchema),
});

export const participantProfileSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,40}$/),
    name: z.string().trim().min(1).max(40),
    preferredGenres: z
      .array(genreSchema)
      .min(1)
      .max(genres.length)
      .refine((value) => new Set(value).size === value.length, {
        message: "Participant genres must not contain duplicates.",
      }),
    source: z.enum(["demo", "user"]),
  })
  .strict();

export type ParticipantProfile = z.infer<typeof participantProfileSchema>;

const participantProfilesSchema = z
  .array(participantProfileSchema)
  .max(6)
  .superRefine((profiles, context) => {
    const ids = new Set<string>();
    for (const [index, profile] of profiles.entries()) {
      if (ids.has(profile.id)) {
        context.addIssue({
          code: "custom",
          path: [index, "id"],
          message: "Participant profile IDs must be unique.",
        });
      }
      ids.add(profile.id);
    }
  });

export const householdPreferencesSchema = z
  .object({
    maxAgeRating: ageRatingSchema,
    captionsRequired: z.boolean(),
    audioDescriptionRequired: z.boolean(),
    preferredGenres: z.array(genreSchema).default([]),
    participantProfiles: participantProfilesSchema.default([]),
  })
  .strict();

export type HouseholdPreferences = z.infer<typeof householdPreferencesSchema>;

export const defaultHouseholdPreferences: HouseholdPreferences = {
  maxAgeRating: "PG",
  captionsRequired: true,
  audioDescriptionRequired: false,
  preferredGenres: ["Family"],
  participantProfiles: [
    {
      id: "demo-viewer-a",
      name: "Demo viewer A",
      preferredGenres: ["Family", "Comedy"],
      source: "demo",
    },
    {
      id: "demo-viewer-b",
      name: "Demo viewer B",
      preferredGenres: ["Science Fiction", "Mystery"],
      source: "demo",
    },
  ],
};

export const updatePreferencesInputSchema = z
  .object({
    maxAgeRating: ageRatingSchema.optional(),
    captionsRequired: z.boolean().optional(),
    audioDescriptionRequired: z.boolean().optional(),
    participantProfiles: participantProfilesSchema.optional(),
    preferredGenres: z
      .array(genreSchema)
      .max(genres.length)
      .refine((value) => new Set(value).size === value.length, {
        message: "Preferred genres must not contain duplicates.",
      })
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one preference must be provided.",
  });

export const getPreferencesOutputSchema = z.object({
  preferences: householdPreferencesSchema,
});

export const updatePreferencesOutputSchema = z.object({
  preferences: householdPreferencesSchema,
  message: z.string(),
});

export const createWatchlistInputSchema = z
  .object({
    titleIds: z.array(z.string().min(1)).min(1).max(20),
  })
  .strict();

export const removeWatchlistInputSchema = z
  .object({
    titleIds: z.array(z.string().min(1)).min(1).max(20),
  })
  .strict();

export const watchlistOutputSchema = z.object({
  watchlist: z.array(catalogTitleSchema),
});

export const createWatchlistOutputSchema = z.object({
  addedIds: z.array(z.string()),
  watchlist: z.array(catalogTitleSchema),
  message: z.string(),
});

export const removeWatchlistOutputSchema = z.object({
  removedIds: z.array(z.string()),
  watchlist: z.array(catalogTitleSchema),
  message: z.string(),
});

export const catalogTitles: readonly CatalogTitle[] = [
  {
    id: "aurora-station",
    title: "Aurora Station",
    synopsis: "A night-shift engineer discovers a signal beneath an abandoned polar research station.",
    genres: ["Science Fiction", "Mystery"],
    durationMinutes: 92,
    ageRating: "PG",
    captionsAvailable: true,
    audioDescriptionAvailable: true,
  },
  {
    id: "the-last-lantern",
    title: "The Last Lantern",
    synopsis: "A young mapmaker follows a living constellation of stars to relight a forgotten coastline.",
    genres: ["Fantasy", "Adventure"],
    durationMinutes: 88,
    ageRating: "PG",
    captionsAvailable: true,
    audioDescriptionAvailable: false,
  },
  {
    id: "small-town-orbit",
    title: "Small Town Orbit",
    synopsis: "A lighthearted comedy where neighbors turn a defunct planetarium into the unlikely heart of their community.",
    genres: ["Comedy", "Family"],
    durationMinutes: 44,
    ageRating: "G",
    captionsAvailable: true,
    audioDescriptionAvailable: true,
  },
  {
    id: "glass-harbor",
    title: "Glass Harbor",
    synopsis: "A restoration artist finds a coded message hidden in the windows of a seaside hotel.",
    genres: ["Mystery", "Drama"],
    durationMinutes: 96,
    ageRating: "PG-13",
    captionsAvailable: true,
    audioDescriptionAvailable: true,
  },
  {
    id: "wildwood-radio",
    title: "Wildwood Radio",
    synopsis: "Two siblings hike into a vast forest to trace a broadcast that predicts the weather.",
    genres: ["Adventure", "Family"],
    durationMinutes: 47,
    ageRating: "PG",
    captionsAvailable: true,
    audioDescriptionAvailable: true,
  },
  {
    id: "borrowed-summer",
    title: "Borrowed Summer",
    synopsis: "A visiting chef and a ferry captain make a pact to save their island's summer festival.",
    genres: ["Romance", "Comedy"],
    durationMinutes: 101,
    ageRating: "PG-13",
    captionsAvailable: false,
    audioDescriptionAvailable: false,
  },
  {
    id: "blue-hour-club",
    title: "Blue Hour Club",
    synopsis: "A late-night jazz club brings together strangers rebuilding their lives in the city.",
    genres: ["Drama", "Romance"],
    durationMinutes: 105,
    ageRating: "PG-13",
    captionsAvailable: true,
    audioDescriptionAvailable: false,
  },
  {
    id: "moonlit-meadow",
    title: "Moonlit Meadow",
    synopsis: "A curious fox helps a young inventor restore a moon-powered village garden.",
    genres: ["Family", "Fantasy"],
    durationMinutes: 42,
    ageRating: "G",
    captionsAvailable: true,
    audioDescriptionAvailable: true,
  },
  {
    id: "copper-sky",
    title: "Copper Sky",
    synopsis: "A traveling mechanic crosses the high desert to deliver a machine that could unite two towns.",
    genres: ["Western", "Adventure"],
    durationMinutes: 93,
    ageRating: "PG",
    captionsAvailable: false,
    audioDescriptionAvailable: true,
  },
  {
    id: "paper-comet",
    title: "Paper Comet",
    synopsis: "A pair of young stargazers build a paper observatory to help their neighborhood find the stars.",
    genres: ["Family", "Science Fiction"],
    durationMinutes: 45,
    ageRating: "G",
    captionsAvailable: true,
    audioDescriptionAvailable: false,
  },
];

export function toCatalogResult(title: CatalogTitle) {
  return {
    ...title,
    genres: [...title.genres],
    genre: title.genres[0]!,
    description: title.synopsis,
  };
}

export function searchCatalog(input: SearchCatalogInput): CatalogTitle[] {
  const filters = searchCatalogInputSchema.parse(input);
  const normalizedQuery = filters.query.toLowerCase();

  return catalogTitles
    .filter((title) => {
      const matchesQuery =
        normalizedQuery.length === 0 ||
        `${title.title} ${title.synopsis} ${title.genres.join(" ")} ${title.durationMinutes} ${title.ageRating ?? "age unverified"}`
          .toLowerCase()
          .includes(normalizedQuery);
      const matchesGenre = filters.genre === undefined || title.genres.includes(filters.genre);
      const matchesDuration =
        filters.maxDurationMinutes === undefined ||
        title.durationMinutes <= filters.maxDurationMinutes;
      const matchesAge =
        filters.maxAgeRating === undefined ||
        (title.ageRating !== null &&
          ageRatingRank[title.ageRating] <= ageRatingRank[filters.maxAgeRating]);
      const matchesCaptions =
        filters.captionsAvailable === undefined ||
        title.captionsAvailable === filters.captionsAvailable;
      const matchesAudioDescription =
        filters.audioDescriptionAvailable === undefined ||
        title.audioDescriptionAvailable === filters.audioDescriptionAvailable;

      return (
        matchesQuery &&
        matchesGenre &&
        matchesDuration &&
        matchesAge &&
        matchesCaptions &&
        matchesAudioDescription
      );
    })
    .slice(0, filters.limit);
}
