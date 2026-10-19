import { z } from "zod";

export const searchCatalogInputSchema = z.object({
  query: z.string().trim().max(100).optional().default(""),
  genre: z.string().trim().min(1).optional(),
  limit: z.number().int().min(1).max(20).optional().default(10),
});

export type SearchCatalogInput = z.input<typeof searchCatalogInputSchema>;

export interface CatalogTitle {
  id: string;
  title: string;
  genre: string;
  year: number;
  description: string;
}

export const catalogTitleSchema = z.object({
  id: z.string(),
  title: z.string(),
  genre: z.string(),
  year: z.number().int(),
  description: z.string(),
});

export const searchCatalogOutputSchema = z.object({
  results: z.array(catalogTitleSchema),
});

export const catalogTitles: readonly CatalogTitle[] = [
  {
    id: "aurora-station",
    title: "Aurora Station",
    genre: "Science Fiction",
    year: 2024,
    description: "A night-shift engineer discovers a signal beneath an abandoned polar research station.",
  },
  {
    id: "the-last-lantern",
    title: "The Last Lantern",
    genre: "Fantasy",
    year: 2022,
    description: "A young mapmaker follows a living constellation to relight a forgotten coastline.",
  },
  {
    id: "small-town-orbit",
    title: "Small Town Orbit",
    genre: "Comedy",
    year: 2023,
    description: "Neighbors turn a defunct planetarium into the unlikely heart of their community.",
  },
  {
    id: "glass-harbor",
    title: "Glass Harbor",
    genre: "Mystery",
    year: 2021,
    description: "A restoration artist finds a coded message hidden in the windows of a seaside hotel.",
  },
  {
    id: "wildwood-radio",
    title: "Wildwood Radio",
    genre: "Adventure",
    year: 2025,
    description: "Two siblings hike into a vast forest to trace a broadcast that predicts the weather.",
  },
  {
    id: "borrowed-summer",
    title: "Borrowed Summer",
    genre: "Romance",
    year: 2020,
    description: "A visiting chef and a ferry captain make a pact to save their island's summer festival.",
  },
  {
    id: "blue-hour-club",
    title: "Blue Hour Club",
    genre: "Drama",
    year: 2024,
    description: "A late-night jazz club brings together strangers rebuilding their lives in the city.",
  },
  {
    id: "moonlit-meadow",
    title: "Moonlit Meadow",
    genre: "Family",
    year: 2023,
    description: "A curious fox helps a young inventor restore a moon-powered village garden.",
  },
  {
    id: "copper-sky",
    title: "Copper Sky",
    genre: "Western",
    year: 2022,
    description: "A traveling mechanic crosses the high desert to deliver a machine that could unite two towns.",
  },
];

export function searchCatalog(input: SearchCatalogInput): CatalogTitle[] {
  const { query, genre, limit } = searchCatalogInputSchema.parse(input);
  const normalizedQuery = query.toLowerCase();
  const normalizedGenre = genre?.toLowerCase();

  return catalogTitles
    .filter((item) => {
      const matchesQuery =
        normalizedQuery.length === 0 ||
        `${item.title} ${item.genre} ${item.year} ${item.description}`
          .toLowerCase()
          .includes(normalizedQuery);
      const matchesGenre =
        normalizedGenre === undefined || item.genre.toLowerCase() === normalizedGenre;

      return matchesQuery && matchesGenre;
    })
    .slice(0, limit);
}
