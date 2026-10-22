import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import {
  catalogTitles,
  createWatchlistInputSchema,
  defaultHouseholdPreferences,
  householdPreferencesSchema,
  removeWatchlistInputSchema,
  updatePreferencesInputSchema,
  type HouseholdPreferences,
} from "@scene-mate/shared";

const householdStateSchema = z
  .object({
    version: z.literal(1),
    preferences: householdPreferencesSchema,
    watchlistIds: z.array(z.string()),
  })
  .strict()
  .superRefine((state, context) => {
    const knownIds = new Set(catalogTitles.map((title) => title.id));
    const seenIds = new Set<string>();
    state.watchlistIds.forEach((id, index) => {
      if (!knownIds.has(id)) {
        context.addIssue({
          code: "custom",
          path: ["watchlistIds", index],
          message: `Unknown catalog title ID: ${id}`,
        });
      }
      if (seenIds.has(id)) {
        context.addIssue({
          code: "custom",
          path: ["watchlistIds", index],
          message: `Duplicate catalog title ID: ${id}`,
        });
      }
      seenIds.add(id);
    });
  });

export type HouseholdState = z.infer<typeof householdStateSchema>;

export interface HouseholdStateStore {
  getState(): Promise<HouseholdState>;
  getPreferences(): Promise<HouseholdPreferences>;
  getWatchlistIds(): Promise<string[]>;
  updatePreferences(changes: unknown): Promise<HouseholdState>;
  createWatchlist(titleIds: unknown): Promise<{ addedIds: string[]; state: HouseholdState }>;
  removeFromWatchlist(titleIds: unknown): Promise<{ removedIds: string[]; state: HouseholdState }>;
  close(): void;
}

export abstract class PersistentHouseholdStore implements HouseholdStateStore {
  private mutationQueue: Promise<void> = Promise.resolve();

  protected abstract readRawState(): Promise<unknown | null>;
  protected abstract persistState(state: HouseholdState): Promise<void>;

  close(): void {}

  async getState(): Promise<HouseholdState> {
    const raw = await this.readRawState();
    if (raw === null) return createDefaultState();
    const parsed = householdStateSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(
        `Household state is invalid: ${parsed.error.issues
          .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
          .join("; ")}`,
      );
    }
    return parsed.data;
  }

  async getPreferences(): Promise<HouseholdPreferences> {
    return (await this.getState()).preferences;
  }

  async getWatchlistIds(): Promise<string[]> {
    return (await this.getState()).watchlistIds;
  }

  async updatePreferences(changes: unknown): Promise<HouseholdState> {
    const parsedChanges = updatePreferencesInputSchema.parse(changes);
    return this.update((state) => ({
      ...state,
      preferences: householdPreferencesSchema.parse({
        ...state.preferences,
        ...parsedChanges,
      }),
    }));
  }

  async createWatchlist(
    titleIds: unknown,
  ): Promise<{ addedIds: string[]; state: HouseholdState }> {
    const parsedInput = createWatchlistInputSchema.parse(titleIds);
    const validIds = new Set(catalogTitles.map((title) => title.id));
    const unknownIds = parsedInput.titleIds.filter((id) => !validIds.has(id));
    if (unknownIds.length > 0) {
      throw new Error(`Unknown catalog title ID${unknownIds.length === 1 ? "" : "s"}: ${unknownIds.join(", ")}`);
    }

    let addedIds: string[] = [];
    const state = await this.update((currentState) => {
      const existingIds = new Set(currentState.watchlistIds);
      addedIds = [...new Set(parsedInput.titleIds)].filter((id) => !existingIds.has(id));
      return {
        ...currentState,
        watchlistIds: [...currentState.watchlistIds, ...addedIds],
      };
    });
    return { addedIds, state };
  }

  async removeFromWatchlist(
    titleIds: unknown,
  ): Promise<{ removedIds: string[]; state: HouseholdState }> {
    const parsedInput = removeWatchlistInputSchema.parse(titleIds);
    const requestedIds = [...new Set(parsedInput.titleIds)];
    const validIds = new Set(catalogTitles.map((title) => title.id));
    const unknownIds = requestedIds.filter((id) => !validIds.has(id));
    if (unknownIds.length > 0) {
      throw new Error(`Unknown catalog title ID${unknownIds.length === 1 ? "" : "s"}: ${unknownIds.join(", ")}`);
    }

    let removedIds: string[] = [];
    const state = await this.update((currentState) => {
      const requested = new Set(requestedIds);
      removedIds = currentState.watchlistIds.filter((id) => requested.has(id));
      return {
        ...currentState,
        watchlistIds: currentState.watchlistIds.filter((id) => !requested.has(id)),
      };
    });
    return { removedIds, state };
  }

  private update(change: (state: HouseholdState) => HouseholdState): Promise<HouseholdState> {
    const operation = this.mutationQueue.then(async () => {
      const currentState = await this.getState();
      const result = householdStateSchema.parse(change(currentState));
      await this.persistState(result);
      return result;
    });
    this.mutationQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

}

export class HouseholdStore extends PersistentHouseholdStore {
  constructor(private readonly filePath: string) {
    super();
  }

  protected async readRawState(): Promise<unknown | null> {
    try {
      const serialized = await readFile(this.filePath, "utf8");
      try {
        return JSON.parse(serialized) as unknown;
      } catch (error) {
        throw new Error(`Household state file contains invalid JSON: ${this.filePath}`, {
          cause: error,
        });
      }
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT") return null;
      throw error;
    }
  }

  protected async persistState(state: HouseholdState): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, {
        encoding: "utf8",
        flag: "wx",
      });
      await rename(temporaryPath, this.filePath);
    } catch (error) {
      try {
        await unlink(temporaryPath);
      } catch (cleanupError) {
        if (!isNodeError(cleanupError) || cleanupError.code !== "ENOENT") {
          throw new Error("Failed to clean up temporary household state file.", {
            cause: cleanupError,
          });
        }
      }
      throw error;
    }
  }
}

function createDefaultState(): HouseholdState {
  return {
    version: 1,
    preferences: { ...defaultHouseholdPreferences },
    watchlistIds: [],
  };
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
