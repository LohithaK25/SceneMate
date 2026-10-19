import { useEffect, useRef, useState, type FormEvent } from "react";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  ageRatings,
  createWatchlistOutputSchema,
  defaultHouseholdPreferences,
  genres,
  getPreferencesOutputSchema,
  searchCatalogInputSchema,
  searchCatalogOutputSchema,
  updatePreferencesInputSchema,
  updatePreferencesOutputSchema,
  watchlistOutputSchema,
  type CatalogTitle,
  type HouseholdPreferences,
  type ParsedSearchCatalogInput,
} from "@scene-mate/shared";
import {
  recommendViewingInputSchema,
  recommendViewingOutputSchema,
  type HarmonyCandidate,
} from "@scene-mate/shared/harmony";

const mcpEndpoint = new URL("/mcp", window.location.origin);
const initialPreferences: HouseholdPreferences = defaultHouseholdPreferences;

interface ToolActivity {
  id: number;
  name: string;
  arguments: Record<string, unknown>;
  status: "running" | "success" | "error";
  output?: unknown;
}

interface PendingWatchlist {
  titles: CatalogTitle[];
}

interface PendingPreferences {
  changes: Partial<HouseholdPreferences>;
}

const availabilityFilters = ["any", "available", "unavailable"] as const;
type AvailabilityFilter = (typeof availabilityFilters)[number];

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : "The MCP request could not be completed.";
}

function App() {
  const clientRef = useRef<Client | null>(null);
  const activitySequence = useRef(0);
  const [connected, setConnected] = useState(false);
  const [ready, setReady] = useState(false);
  const [tools, setTools] = useState<string[]>([]);
  const [preferences, setPreferences] = useState<HouseholdPreferences>(initialPreferences);
  const [preferenceDraft, setPreferenceDraft] = useState<HouseholdPreferences>(initialPreferences);
  const [watchlist, setWatchlist] = useState<CatalogTitle[]>([]);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [maxDuration, setMaxDuration] = useState("45");
  const [harmonyQuery, setHarmonyQuery] = useState("lighthearted");
  const [harmonyMinutes, setHarmonyMinutes] = useState("45");
  const [harmonyTargetMinutes, setHarmonyTargetMinutes] = useState("45");
  const [harmonyMaxAgeRating, setHarmonyMaxAgeRating] = useState("");
  const [harmonyCaptionsRequired, setHarmonyCaptionsRequired] = useState(true);
  const [harmonyAudioDescriptionRequired, setHarmonyAudioDescriptionRequired] = useState(false);
  const [harmonyResults, setHarmonyResults] = useState<HarmonyCandidate[]>([]);
  const [harmonyExplanation, setHarmonyExplanation] = useState("");
  const [harmonyFormula, setHarmonyFormula] = useState("");
  const [harmonyExclusions, setHarmonyExclusions] = useState<
    Array<{ title: CatalogTitle; reasons: string[] }>
  >([]);
  const [harmonySearched, setHarmonySearched] = useState(false);
  const [comparisonIds, setComparisonIds] = useState<string[]>([]);
  const [captionsFilter, setCaptionsFilter] = useState<AvailabilityFilter>("available");
  const [audioDescriptionFilter, setAudioDescriptionFilter] = useState<AvailabilityFilter>("any");
  const [results, setResults] = useState<CatalogTitle[]>([]);
  const [lastSearch, setLastSearch] = useState<ParsedSearchCatalogInput | null>(null);
  const [searchPerformed, setSearchPerformed] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pendingWatchlist, setPendingWatchlist] = useState<PendingWatchlist | null>(null);
  const [pendingPreferences, setPendingPreferences] = useState<PendingPreferences | null>(null);
  const [activity, setActivity] = useState<ToolActivity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyTool, setBusyTool] = useState<string | null>(null);

  async function invokeTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<CallToolResult> {
    const client = clientRef.current;
    if (!client) {
      throw new Error("The MCP client is not connected yet.");
    }
    const id = ++activitySequence.current;
    setActivity((previous) => [{ id, name, arguments: args, status: "running" }, ...previous]);
    try {
      const response = await client.callTool(
        { name, arguments: args },
        CallToolResultSchema,
      );
      const output = CallToolResultSchema.parse(response);
      setActivity((previous) =>
        previous.map((entry) =>
          entry.id === id
            ? { ...entry, status: output.isError ? "error" : "success", output }
            : entry,
        ),
      );
      if (output.isError) {
        const readable = output.content
          .filter((item) => item.type === "text")
          .map((item) => item.text)
          .join("\n");
        throw new Error(readable || `${name} returned an MCP tool error.`);
      }
      return output;
    } catch (caught) {
      const message = formatError(caught);
      setActivity((previous) =>
        previous.map((entry) =>
          entry.id === id && entry.status === "running"
            ? { ...entry, status: "error", output: { error: message } }
            : entry,
        ),
      );
      throw caught;
    }
  }

  useEffect(() => {
    let active = true;
    const transport = new StreamableHTTPClientTransport(mcpEndpoint);
    const client = new Client({ name: "scene-mate-web", version: "0.2.0" });
    clientRef.current = client;

    async function connect(): Promise<void> {
      try {
        await client.connect(transport);
        const { tools: availableTools } = await client.listTools();
        if (!active) return;
        setTools(availableTools.map((tool) => tool.name));
        setConnected(true);
        const preferenceResult = await invokeTool("get_household_preferences", {});
        const savedPreferences = getPreferencesOutputSchema.parse(
          preferenceResult.structuredContent,
        ).preferences;
        if (active) {
          setPreferences(savedPreferences);
          setPreferenceDraft(savedPreferences);
          setCaptionsFilter(savedPreferences.captionsRequired ? "available" : "any");
          setAudioDescriptionFilter(savedPreferences.audioDescriptionRequired ? "available" : "any");
        }
        const watchlistResult = await invokeTool("get_watchlist", {});
        const savedWatchlist = watchlistOutputSchema.parse(
          watchlistResult.structuredContent,
        ).watchlist;
        if (active) {
          setWatchlist(savedWatchlist);
          setReady(true);
        }
      } catch (caught) {
        if (active) setError(formatError(caught));
      }
    }

    void connect();
    return () => {
      active = false;
      if (clientRef.current === client) clientRef.current = null;
      void client.close();
    };
  }, []);

  async function handleSearch(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusyTool("search_catalog");
    setSearchPerformed(true);
    setSelectedIds([]);
    setPendingWatchlist(null);
    try {
      const args = searchCatalogInputSchema.parse({
        query,
        maxDurationMinutes: Number(maxDuration),
        maxAgeRating: preferences.maxAgeRating,
        ...(genre ? { genre } : {}),
        ...(captionsFilter !== "any" ? { captionsAvailable: captionsFilter === "available" } : {}),
        ...(audioDescriptionFilter !== "any"
          ? { audioDescriptionAvailable: audioDescriptionFilter === "available" }
          : {}),
      });
      const response = await invokeTool("search_catalog", args);
      const parsed = searchCatalogOutputSchema.parse(response.structuredContent);
      setResults(parsed.results);
      setLastSearch(args);
    } catch (caught) {
      setResults([]);
      setLastSearch(null);
      setError(formatError(caught));
    } finally {
      setBusyTool(null);
    }
  }

  async function handleHarmony(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusyTool("recommend_viewing");
    setHarmonySearched(true);
    setComparisonIds([]);
    try {
      const args = recommendViewingInputSchema.parse({
        availableMinutes: Number(harmonyMinutes),
        targetMinutes: Number(harmonyTargetMinutes) || undefined,
        theme: harmonyQuery,
        captionsRequired: harmonyCaptionsRequired,
        audioDescriptionRequired: harmonyAudioDescriptionRequired,
        ...(harmonyMaxAgeRating ? { maxAgeRating: harmonyMaxAgeRating } : {}),
        preferredGenres: preferences.preferredGenres,
      });
      const response = await invokeTool("recommend_viewing", args);
      const recommendation = recommendViewingOutputSchema.parse(response.structuredContent);
      setHarmonyResults(recommendation.recommendations);
      setHarmonyExplanation(recommendation.explanation);
      setHarmonyFormula(recommendation.formula);
      setHarmonyExclusions(recommendation.exclusions);
    } catch (caught) {
      setHarmonyResults([]);
      setHarmonyExplanation("");
      setHarmonyFormula("");
      setHarmonyExclusions([]);
      setError(formatError(caught));
    } finally {
      setBusyTool(null);
    }
  }

  function reviewTitles(titles: CatalogTitle[]): void {
    if (titles.length === 0) {
      setError("Select at least one title to review before adding it.");
      return;
    }
    setError(null);
    setPendingWatchlist({ titles });
  }

  function toggleSelected(id: string): void {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id],
    );
  }

  function reviewWatchlist(): void {
    const titles = results.filter((title) => selectedIds.includes(title.id));
    reviewTitles(titles);
  }

  function toggleComparison(id: string): void {
    setComparisonIds((current) => {
      if (current.includes(id)) return current.filter((selected) => selected !== id);
      if (current.length >= 2) {
        setError("Compare up to two titles at a time. Remove one selection first.");
        return current;
      }
      setError(null);
      return [...current, id];
    });
  }

  async function confirmWatchlist(): Promise<void> {
    if (!pendingWatchlist) return;
    setBusyTool("create_watchlist");
    setError(null);
    setNotice(null);
    try {
      const response = await invokeTool("create_watchlist", {
        titleIds: pendingWatchlist.titles.map((title) => title.id),
      });
      const saved = createWatchlistOutputSchema.parse(response.structuredContent);
      setWatchlist(saved.watchlist);
      setNotice(saved.message);
      setPendingWatchlist(null);
      setSelectedIds([]);
    } catch (caught) {
      setError(formatError(caught));
    } finally {
      setBusyTool(null);
    }
  }

  function reviewPreferences(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const changes: Partial<HouseholdPreferences> = {};
    if (preferenceDraft.maxAgeRating !== preferences.maxAgeRating) {
      changes.maxAgeRating = preferenceDraft.maxAgeRating;
    }
    if (preferenceDraft.captionsRequired !== preferences.captionsRequired) {
      changes.captionsRequired = preferenceDraft.captionsRequired;
    }
    if (preferenceDraft.audioDescriptionRequired !== preferences.audioDescriptionRequired) {
      changes.audioDescriptionRequired = preferenceDraft.audioDescriptionRequired;
    }
    if (
      JSON.stringify(preferenceDraft.preferredGenres) !==
      JSON.stringify(preferences.preferredGenres)
    ) {
      changes.preferredGenres = preferenceDraft.preferredGenres;
    }
    if (
      JSON.stringify(preferenceDraft.participantProfiles) !==
      JSON.stringify(preferences.participantProfiles)
    ) {
      changes.participantProfiles = preferenceDraft.participantProfiles.map((profile) => ({
        ...profile,
        source: "user" as const,
      }));
    }
    const parsed = updatePreferencesInputSchema.safeParse(changes);
    if (!parsed.success) {
      setError(
        Object.keys(changes).length === 0
          ? "There are no preference changes to save."
          : parsed.error.issues.map((issue) => issue.message).join("; "),
      );
      setPendingPreferences(null);
      return;
    }
    setError(null);
    setPendingPreferences({ changes: parsed.data });
  }

  async function confirmPreferences(): Promise<void> {
    if (!pendingPreferences) return;
    setBusyTool("update_preferences");
    setError(null);
    setNotice(null);
    try {
      const response = await invokeTool("update_preferences", pendingPreferences.changes);
      const saved = updatePreferencesOutputSchema.parse(response.structuredContent);
      setPreferences(saved.preferences);
      setPreferenceDraft(saved.preferences);
      setCaptionsFilter(saved.preferences.captionsRequired ? "available" : "any");
      setAudioDescriptionFilter(saved.preferences.audioDescriptionRequired ? "available" : "any");
      setPendingPreferences(null);
      setNotice(saved.message);
    } catch (caught) {
      setError(formatError(caught));
    } finally {
      setBusyTool(null);
    }
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SceneMate home">
          <span className="brand-mark">S</span>
          <span>SceneMate</span>
        </a>
        <div className={`connection ${connected ? "is-connected" : ""}`} role="status">
          <span className="connection-dot" />
          {connected ? "MCP connected" : "Connecting to MCP"}
        </div>
      </header>

      <section className="hero">
        <p className="eyebrow">Your next watch, together</p>
        <h1>Make tonight<br />a movie night.</h1>
        <p className="hero-copy">
          “We have 45 minutes tonight. Find something everyone can enjoy, make sure captions are
          available, and prepare our watchlist.”
        </p>
      </section>

      <section className="harmony-section" aria-labelledby="harmony-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">The SceneMate Harmony Engine</p>
            <h2 id="harmony-heading">A group pick, with the reasoning out in the open</h2>
          </div>
          <span className="tool-pill">
            <span className="tool-indicator" />
            {tools.includes("recommend_viewing") ? "recommend_viewing ready" : "Loading MCP tool"}
          </span>
        </div>
        <p className="harmony-intro">
          Duration, verified age suitability, and required accessibility screen titles out first.
          Eligible picks balance the stated preferences of the demo group—not guesses about how
          anyone feels.
        </p>
        <form className="harmony-form" onSubmit={handleHarmony}>
          <label>
            <span>Your request or theme</span>
            <input
              aria-label="Your request or theme"
              value={harmonyQuery}
              onChange={(event) => setHarmonyQuery(event.target.value)}
              maxLength={100}
              placeholder="A theme is a soft preference, e.g. “lighthearted”"
            />
          </label>
          <label>
            <span>Ideal runtime (optional)</span>
            <input
              aria-label="Target duration (minutes)"
              type="number"
              min="1"
              max={harmonyMinutes || 600}
              value={harmonyTargetMinutes}
              onChange={(event) => setHarmonyTargetMinutes(event.target.value)}
            />
          </label>
          <label>
            <span>Available time (minutes)</span>
            <input
              type="number"
              min="1"
              max="600"
              required
              value={harmonyMinutes}
              onChange={(event) => setHarmonyMinutes(event.target.value)}
            />
          </label>
          <label>
            <span>Age suitability limit</span>
            <select
              aria-label="Recommendation age suitability limit"
              value={harmonyMaxAgeRating}
              onChange={(event) => setHarmonyMaxAgeRating(event.target.value)}
            >
              <option value="">Use household limit ({preferences.maxAgeRating})</option>
              {ageRatings.map((rating) => (
                <option key={rating} value={rating}>{rating} or below</option>
              ))}
            </select>
          </label>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={harmonyCaptionsRequired}
              onChange={(event) => setHarmonyCaptionsRequired(event.target.checked)}
            />
            <span>Require captions</span>
          </label>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={harmonyAudioDescriptionRequired}
              onChange={(event) => setHarmonyAudioDescriptionRequired(event.target.checked)}
            />
            <span>Require audio description</span>
          </label>
          <button type="submit" disabled={!connected || !ready || busyTool !== null}>
            {busyTool === "recommend_viewing" ? "Finding harmony…" : "Find our best fit"}
            {busyTool !== "recommend_viewing" && <span aria-hidden="true">↗</span>}
          </button>
        </form>
        <p className="formula-note">
          <strong>Consensus score:</strong> participant average (30) + weakest participant (35) +
          participant coverage (15) + shared household fit (10) + theme relevance (5) + target
          duration fit (5). Themes are soft. No target runtime means no runtime points. Hard
          requirements are never scored around.
        </p>

        {harmonySearched && (
          <div className="harmony-results" aria-live="polite">
            <div className="results-heading">
              <div>
                <p className="eyebrow">Ranked by transparent fit</p>
                <h3>{busyTool === "recommend_viewing" ? "Ranking eligible titles…" : `${harmonyResults.length} eligible recommendations`}</h3>
              </div>
            </div>
            {harmonyExplanation && (
              <p className={harmonyResults.length ? "harmony-explanation" : "empty-state"} role="status">
                {harmonyExplanation}
              </p>
            )}
            {harmonyFormula && (
              <details className="formula-details">
                <summary>Read the scoring formula and limitations</summary>
                <p>{harmonyFormula}</p>
                <p>The ranking is deterministic and uses only explicitly listed preferences. Demonstration profiles are labeled; scores are not predictions of enjoyment. Unknown age or accessibility metadata cannot satisfy a mandatory requirement.</p>
              </details>
            )}
            {harmonyResults.length > 0 && (
              <ol className="recommendation-list">
                {harmonyResults.map((candidate, index) => (
                  <HarmonyCard
                    key={candidate.title.id}
                    candidate={candidate}
                    rank={index + 1}
                    selectedForComparison={comparisonIds.includes(candidate.title.id)}
                    alreadySaved={watchlist.some((saved) => saved.id === candidate.title.id)}
                    busy={busyTool !== null}
                    onCompare={() => toggleComparison(candidate.title.id)}
                    onAdd={() => reviewTitles([candidate.title])}
                  />
                ))}
              </ol>
            )}
            {harmonyResults.length === 0 && !busyTool && harmonyExclusions.length === 0 && (
              <p className="empty-state">No title matches. Try a broader theme or more available time.</p>
            )}
            {harmonyExclusions.length > 0 && (
              <details className="exclusions-details">
                <summary>{harmonyExclusions.length} title{harmonyExclusions.length === 1 ? " was" : "s were"} excluded by hard constraints</summary>
                <ul>
                  {harmonyExclusions.map((excluded) => (
                    <li key={excluded.title.id}>
                      <strong>{excluded.title.title}</strong>: {excluded.reasons.join("; ")}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {comparisonIds.length === 2 && (
              <HarmonyComparison
                candidates={harmonyResults.filter((item) => comparisonIds.includes(item.title.id))}
                onClose={() => setComparisonIds([])}
              />
            )}
          </div>
        )}
      </section>

      <section className="discovery-card" aria-labelledby="search-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">A pick for everyone</p>
            <h2 id="search-heading">Set your movie-night filters</h2>
          </div>
          <span className="tool-pill">
            <span className="tool-indicator" />
            {tools.includes("search_catalog") ? "search_catalog ready" : "Loading MCP tools"}
          </span>
        </div>

        <form className="search-form workflow-search" onSubmit={handleSearch}>
          <label className="query-field">
            <span>Keyword</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Try “stars” or “adventure”"
              maxLength={100}
            />
          </label>
          <label className="genre-field">
            <span>Genre</span>
            <select value={genre} onChange={(event) => setGenre(event.target.value)}>
              <option value="">Any genre</option>
              {[
                "Adventure",
                "Comedy",
                "Drama",
                "Family",
                "Fantasy",
                "Mystery",
                "Romance",
                "Science Fiction",
                "Western",
              ].map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label className="duration-field">
            <span>Up to (minutes)</span>
            <input
              type="number"
              min="1"
              max="600"
              required
              value={maxDuration}
              onChange={(event) => setMaxDuration(event.target.value)}
            />
          </label>
          <label className="filter-check availability-filter">
            <span>Captions</span>
            <select
              value={captionsFilter}
              onChange={(event) => {
                if (isAvailabilityFilter(event.target.value)) setCaptionsFilter(event.target.value);
              }}
            >
              <option value="available">Available</option>
              <option value="unavailable">Unavailable</option>
              <option value="any">Any</option>
            </select>
          </label>
          <label className="filter-check availability-filter">
            <span>Audio description</span>
            <select
              value={audioDescriptionFilter}
              onChange={(event) => {
                if (isAvailabilityFilter(event.target.value)) {
                  setAudioDescriptionFilter(event.target.value);
                }
              }}
            >
              <option value="any">Any</option>
              <option value="available">Available</option>
              <option value="unavailable">Unavailable</option>
            </select>
          </label>
          <p className="active-rating">
            Age limit follows household preference: <strong>{preferences.maxAgeRating}</strong>
          </p>
          <button type="submit" disabled={!connected || !ready || busyTool !== null}>
            {busyTool === "search_catalog" ? "Searching…" : "Find a watch"}
            {busyTool !== "search_catalog" && <span aria-hidden="true">↗</span>}
          </button>
        </form>
        {error && <p className="error-message" role="alert">{error}</p>}
        {notice && <p className="success-message" role="status">{notice}</p>}
      </section>

      <section className="preferences-section" aria-labelledby="preferences-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Saved for your household</p>
            <h2 id="preferences-heading">Viewing preferences</h2>
          </div>
          <span className="tool-pill">get_household_preferences</span>
        </div>
        <form className="preferences-form" onSubmit={reviewPreferences}>
          <label>
            <span>Maximum age rating</span>
            <select
              value={preferenceDraft.maxAgeRating}
              onChange={(event) =>
                setPreferenceDraft((current) => ({
                  ...current,
                  maxAgeRating: event.target.value as HouseholdPreferences["maxAgeRating"],
                }))
              }
            >
              {ageRatings.map((rating) => <option key={rating} value={rating}>{rating}</option>)}
            </select>
          </label>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={preferenceDraft.captionsRequired}
              onChange={(event) =>
                setPreferenceDraft((current) => ({
                  ...current,
                  captionsRequired: event.target.checked,
                }))
              }
            />
            <span>Prefer titles with captions</span>
          </label>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={preferenceDraft.audioDescriptionRequired}
              onChange={(event) =>
                setPreferenceDraft((current) => ({
                  ...current,
                  audioDescriptionRequired: event.target.checked,
                }))
              }
            />
            <span>Prefer audio description</span>
          </label>
          <fieldset className="preferred-genres">
            <legend>Shared household preferred genres</legend>
            {genres.map((option) => (
              <label key={option}>
                <input
                  type="checkbox"
                  checked={preferenceDraft.preferredGenres.includes(option)}
                  onChange={(event) =>
                    setPreferenceDraft((current) => ({
                      ...current,
                      preferredGenres: event.target.checked
                        ? [...current.preferredGenres, option]
                        : current.preferredGenres.filter((item) => item !== option),
                    }))
                  }
                />
                {option}
              </label>
            ))}
          </fieldset>
          <fieldset className="participant-editor">
            <legend>Group genre preferences <span>Demo profiles are examples until edited and saved</span></legend>
            {preferenceDraft.participantProfiles.map((profile, index) => (
              <section className="participant-draft" key={profile.id}>
                <label>
                  <span>{profile.source === "demo" ? `${profile.name} (demo)` : "Participant name"}</span>
                  <input
                    aria-label={`Participant ${index + 1} name`}
                    maxLength={40}
                    value={profile.name}
                    onChange={(event) => setPreferenceDraft((current) => ({
                      ...current,
                      participantProfiles: current.participantProfiles.map((item) =>
                        item.id === profile.id
                          ? { ...item, name: event.target.value, source: "user" }
                          : item,
                      ),
                    }))}
                  />
                </label>
                <fieldset className="preferred-genres participant-genres">
                  <legend>Genres for {profile.name || `participant ${index + 1}`}</legend>
                  {genres.map((option) => (
                    <label key={option}>
                      <input
                        type="checkbox"
                        checked={profile.preferredGenres.includes(option)}
                        onChange={(event) => setPreferenceDraft((current) => ({
                          ...current,
                          participantProfiles: current.participantProfiles.map((item) => {
                            if (item.id !== profile.id) return item;
                            const selected = event.target.checked
                              ? [...item.preferredGenres, option]
                              : item.preferredGenres.filter((genreName) => genreName !== option);
                            return { ...item, preferredGenres: selected, source: "user" };
                          }),
                        }))}
                      />
                      {option}
                    </label>
                  ))}
                </fieldset>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setPreferenceDraft((current) => ({
                    ...current,
                    participantProfiles: current.participantProfiles.filter((item) => item.id !== profile.id),
                  }))}
                >
                  Remove {profile.name}
                </button>
              </section>
            ))}
            {preferenceDraft.participantProfiles.length < 6 && (
              <button
                className="secondary-button"
                type="button"
                onClick={() => setPreferenceDraft((current) => ({
                  ...current,
                  participantProfiles: [
                    ...current.participantProfiles,
                    {
                      id: `viewer-${crypto.randomUUID().slice(0, 8)}`,
                      name: `Viewer ${current.participantProfiles.length + 1}`,
                      preferredGenres: ["Family"],
                      source: "user",
                    },
                  ],
                }))}
              >
                Add participant profile
              </button>
            )}
          </fieldset>
          <button className="secondary-button" type="submit" disabled={!connected || !ready || busyTool !== null}>
            Review preference changes
          </button>
        </form>
        {pendingPreferences && (
          <section className="confirmation-panel" aria-labelledby="preferences-confirm-title">
            <p className="eyebrow">Review before saving</p>
            <h3 id="preferences-confirm-title">Save these household preferences?</h3>
            <dl className="change-list">
              {Object.entries(pendingPreferences.changes).map(([key, value]) => (
                <div key={key}><dt>{preferenceLabel(key)}</dt><dd>{preferenceChangeValue(key, value)}</dd></div>
              ))}
            </dl>
            <div className="confirmation-actions">
              <button className="secondary-button" type="button" onClick={() => setPendingPreferences(null)}>Cancel</button>
              <button type="button" disabled={busyTool !== null} onClick={() => void confirmPreferences()}>
                {busyTool === "update_preferences" ? "Saving…" : "Confirm and save"}
              </button>
            </div>
          </section>
        )}
      </section>

      {searchPerformed && (
        <section className="results-section" aria-live="polite" aria-labelledby="results-heading">
          <div className="results-heading">
            <div>
              <p className="eyebrow">Matched to your evening</p>
              <h2 id="results-heading">
                {busyTool === "search_catalog"
                  ? "Searching the catalog…"
                  : results.length > 0
                    ? `${results.length} ${results.length === 1 ? "story" : "stories"} to explore`
                    : "No titles matched"}
              </h2>
            </div>
            {results.length > 0 && <span className="result-count">{results.length} MATCHES</span>}
          </div>
          {results.length === 0 && busyTool !== "search_catalog" && (
            <p className="empty-state">Try a longer time window or relax an accessibility or age filter.</p>
          )}
          {results.length > 0 && (
            <>
              <div className="title-grid">
                {results.map((title, index) => (
                  <article className="title-card" key={title.id}>
                    <div className={`poster poster-${index % 4}`}>
                      <span>{title.genres[0]}</span>
                      <strong>{title.title.split(" ").map((word) => word[0]).join("")}</strong>
                      <small>{title.durationMinutes} MIN</small>
                    </div>
                    <div className="title-copy">
                      <div className="title-meta">
                        <span>{title.genres.join(" · ")}</span>
                        <span>{ageRatingLabel(title.ageRating)}</span>
                      </div>
                      <h3>{title.title}</h3>
                      <p>{title.synopsis}</p>
                      <ul className="title-details">
                        <li>{title.durationMinutes} minutes</li>
                        <li>{accessibilityLabel(title.captionsAvailable, "Captions")}</li>
                        <li>{accessibilityLabel(title.audioDescriptionAvailable, "Audio description")}</li>
                      </ul>
                      {lastSearch && <p className="match-reason">{whyMatches(title, lastSearch)}</p>}
                      <label className="select-title">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(title.id)}
                          onChange={() => toggleSelected(title.id)}
                          disabled={busyTool !== null || watchlist.some((saved) => saved.id === title.id)}
                        />
                        <span>
                          {watchlist.some((saved) => saved.id === title.id)
                            ? "Already on your watchlist"
                            : "Add this title to the review"}
                        </span>
                      </label>
                    </div>
                  </article>
                ))}
              </div>
              {selectedIds.length > 0 && (
                <div className="selection-bar">
                  <span>{selectedIds.length} title{selectedIds.length === 1 ? "" : "s"} selected</span>
                  <button type="button" onClick={reviewWatchlist} disabled={busyTool !== null}>
                    Review watchlist change
                  </button>
                </div>
              )}
            </>
          )}
          {pendingWatchlist && (
            <section className="confirmation-panel" aria-labelledby="watchlist-confirm-title">
              <p className="eyebrow">Review before adding</p>
              <h3 id="watchlist-confirm-title">Add these titles to your household watchlist?</h3>
              <ul className="review-titles">
                {pendingWatchlist.titles.map((title) => (
                  <li key={title.id}>{title.title} <span>{title.durationMinutes} min · {ageRatingLabel(title.ageRating)}</span></li>
                ))}
              </ul>
              <div className="confirmation-actions">
                <button className="secondary-button" type="button" onClick={() => setPendingWatchlist(null)}>Cancel</button>
                <button type="button" disabled={busyTool !== null} onClick={() => void confirmWatchlist()}>
                  {busyTool === "create_watchlist" ? "Adding…" : "Confirm and add"}
                </button>
              </div>
            </section>
          )}
        </section>
      )}

      <section className="watchlist-section" aria-labelledby="watchlist-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Saved across sessions</p>
            <h2 id="watchlist-heading">Your household watchlist</h2>
          </div>
          <span className="tool-pill">get_watchlist</span>
        </div>
        {watchlist.length === 0
          ? <p className="empty-state">Your watchlist is ready when you are. Add a title from your search results.</p>
          : <ul className="saved-list">{watchlist.map((title) => (
            <li key={title.id}>
              <span>{title.title}</span>
              <span>{title.durationMinutes} min · {ageRatingLabel(title.ageRating)} · {title.genres.join(", ")}</span>
            </li>
          ))}</ul>}
      </section>

      <section className="activity-section" aria-labelledby="activity-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Real protocol calls</p>
            <h2 id="activity-heading">MCP activity</h2>
          </div>
          <span className="tool-pill">Streamable HTTP</span>
        </div>
        {activity.length === 0
          ? <p className="empty-state">Waiting for MCP tool activity.</p>
          : <div className="activity-list">{activity.map((entry) => (
            <details className="activity-entry" key={entry.id}>
              <summary>
                <span className={`activity-status status-${entry.status}`} />
                <strong>{entry.name}</strong>
                <span>{entry.status}</span>
              </summary>
              <p className="activity-label">Arguments</p>
              <pre>{JSON.stringify(entry.arguments, null, 2)}</pre>
              <p className="activity-label">Returned output</p>
              <pre>{entry.output === undefined ? "Waiting for response…" : JSON.stringify(entry.output, null, 2)}</pre>
            </details>
          ))}</div>}
      </section>

      <footer className="footer">
        <span>Made for the moments you watch together.</span>
        <span className="protocol-label">Model Context Protocol · Streamable HTTP · Local demo</span>
      </footer>
    </main>
  );
}

function preferenceLabel(key: string): string {
  switch (key) {
    case "maxAgeRating":
      return "Maximum age rating";
    case "captionsRequired":
      return "Captions preferred";
    case "audioDescriptionRequired":
      return "Audio description preferred";
    case "preferredGenres":
      return "Shared preferred genres";
    case "participantProfiles":
      return "Participant genre profiles";
    default:
      return key;
  }
}

function preferenceChangeValue(key: string, value: unknown): string {
  if (key === "participantProfiles" && Array.isArray(value)) {
    return value
      .map((profile) => {
        if (!profile || typeof profile !== "object" || !("name" in profile)) return "Invalid profile";
        const genres = "preferredGenres" in profile && Array.isArray(profile.preferredGenres)
          ? profile.preferredGenres.join(", ")
          : "no genres";
        return `${String(profile.name)}: ${genres}`;
      })
      .join("; ") || "No participant profiles";
  }
  if (Array.isArray(value)) return value.join(", ") || "None";
  return String(value);
}

function HarmonyCard({
  candidate,
  rank,
  selectedForComparison,
  alreadySaved,
  busy,
  onCompare,
  onAdd,
}: {
  candidate: HarmonyCandidate;
  rank: number;
  selectedForComparison: boolean;
  alreadySaved: boolean;
  busy: boolean;
  onCompare: () => void;
  onAdd: () => void;
}) {
  const { title, score, breakdown } = candidate;
  return (
    <li className="harmony-card">
      <div className="harmony-rank">{String(rank).padStart(2, "0")}</div>
      <div className="harmony-card-main">
        <div className="harmony-card-heading">
          <div>
            <p className="eyebrow">{title.genres.join(" · ")} · {title.durationMinutes} MIN · {ageRatingLabel(title.ageRating)}</p>
            <h4>{title.title}</h4>
          </div>
          <div className="compatibility-score" aria-label={`Harmony consensus score ${score} out of 100`}>
            <strong>{score}</strong><span>/100</span>
            <small>consensus fit</small>
          </div>
        </div>
        <p className="harmony-synopsis">{title.synopsis}</p>
        <p className="harmony-reason-label">Why this fits</p>
        <div className="constraint-chips">
          <span>✓ ≤ {title.durationMinutes} min</span>
          <span>{title.ageRating ? `✓ Verified age ${title.ageRating}` : "Age suitability not verified"}</span>
          <span>{accessibilityLabel(title.captionsAvailable, "Captions")}</span>
          <span>{accessibilityLabel(title.audioDescriptionAvailable, "Audio description")}</span>
        </div>
        <div className="score-breakdown" aria-label="Consensus score breakdown">
          <ScoreLine label="Participant average" value={breakdown.participantAggregate} max={30} />
          <ScoreLine label="Weakest participant" value={breakdown.weakestParticipant} max={35} />
          <ScoreLine label="Participant coverage" value={breakdown.participantCoverage} max={15} />
          <ScoreLine label="Shared household fit" value={breakdown.sharedPreferenceFit} max={10} />
          <ScoreLine label="Theme relevance" value={breakdown.themeRelevance} max={5} />
          <ScoreLine label="Target runtime" value={breakdown.targetTimeFit} max={5} />
        </div>
        {candidate.participantFits.length > 0 && (
          <details className="participant-fits">
            <summary>Preference fit by stated profile ({candidate.participantsCovered}/{candidate.participantCount} have a genre match)</summary>
            <ul>
              {candidate.participantFits.map((fit) => (
                <li key={fit.participantId}>
                  <strong>{fit.name}</strong>{fit.source === "demo" && " (demo)"}: {fit.fit}% genre fit
                  {fit.matchedGenres.length ? ` · matches ${fit.matchedGenres.join(", ")}` : " · no stated genre match"}
                  {fit.unmetGenres.length ? ` · unmet: ${fit.unmetGenres.join(", ")}` : ""}
                </li>
              ))}
            </ul>
          </details>
        )}
        <ul className="harmony-reasons">
          {candidate.reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
        {candidate.tradeoffs.length > 0 && (
          <p className="tradeoff-note"><strong>Trade-offs:</strong> {candidate.tradeoffs.join("; ")}</p>
        )}
        {candidate.alternativeFor.length > 0 && (
          <p className="tradeoff-note"><strong>May prefer another genre match:</strong> {candidate.alternativeFor.join(", ")} (based only on stated profile genres).</p>
        )}
        <div className="harmony-actions">
          <label className="select-title">
            <input type="checkbox" checked={selectedForComparison} onChange={onCompare} disabled={busy} />
            <span>{selectedForComparison ? "Selected to compare" : "Compare this title"}</span>
          </label>
          <button type="button" className="secondary-button" onClick={onAdd} disabled={busy || alreadySaved}>
            {alreadySaved ? "On your watchlist" : "Review watchlist addition"}
          </button>
        </div>
      </div>
    </li>
  );
}

function ScoreLine({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div className="score-line">
      <span>{label}</span>
      <progress value={value} max={max} aria-label={`${label}: ${value} of ${max}`} />
      <strong>{value}/{max}</strong>
    </div>
  );
}

function HarmonyComparison({
  candidates,
  onClose,
}: {
  candidates: HarmonyCandidate[];
  onClose: () => void;
}) {
  if (candidates.length !== 2) return null;
  const [first, second] = candidates;
  if (!first || !second) return null;
  return (
    <section className="comparison-panel" aria-labelledby="comparison-heading">
      <div className="comparison-heading">
        <div>
          <p className="eyebrow">Side by side</p>
          <h3 id="comparison-heading">Compare your two picks</h3>
        </div>
        <button className="secondary-button" type="button" onClick={onClose}>Clear comparison</button>
      </div>
      <div className="comparison-table-wrap">
        <table>
          <caption className="sr-only">Side-by-side title and compatibility comparison</caption>
          <thead>
            <tr><th scope="col">What matters</th><th scope="col">{first.title.title}</th><th scope="col">{second.title.title}</th></tr>
          </thead>
          <tbody>
            <tr><th scope="row">Consensus score</th><td>{first.score}/100</td><td>{second.score}/100</td></tr>
            <tr><th scope="row">Duration / rating</th><td>{first.title.durationMinutes} min · {ageRatingLabel(first.title.ageRating)}</td><td>{second.title.durationMinutes} min · {ageRatingLabel(second.title.ageRating)}</td></tr>
            <tr><th scope="row">Genres</th><td>{first.title.genres.join(", ")}</td><td>{second.title.genres.join(", ")}</td></tr>
            <tr><th scope="row">Captions / audio description</th><td>{accessibilityLabel(first.title.captionsAvailable, "Captions")} · {accessibilityLabel(first.title.audioDescriptionAvailable, "Audio description")}</td><td>{accessibilityLabel(second.title.captionsAvailable, "Captions")} · {accessibilityLabel(second.title.audioDescriptionAvailable, "Audio description")}</td></tr>
            <tr><th scope="row">Consensus breakdown</th><td>Average {first.breakdown.participantAggregate} · Weakest {first.breakdown.weakestParticipant} · Coverage {first.breakdown.participantCoverage} · Shared {first.breakdown.sharedPreferenceFit} · Theme {first.breakdown.themeRelevance} · Target {first.breakdown.targetTimeFit}</td><td>Average {second.breakdown.participantAggregate} · Weakest {second.breakdown.weakestParticipant} · Coverage {second.breakdown.participantCoverage} · Shared {second.breakdown.sharedPreferenceFit} · Theme {second.breakdown.themeRelevance} · Target {second.breakdown.targetTimeFit}</td></tr>
            <tr><th scope="row">Trade-offs</th><td>{first.tradeoffs.join("; ") || "None noted"}</td><td>{second.tradeoffs.join("; ") || "None noted"}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function isAvailabilityFilter(value: string): value is AvailabilityFilter {
  return availabilityFilters.some((filter) => filter === value);
}

function accessibilityLabel(value: boolean | null, feature: string): string {
  if (value === null) return `${feature} not verified`;
  return value ? `${feature} verified available` : `${feature} verified unavailable`;
}

function ageRatingLabel(value: CatalogTitle["ageRating"]): string {
  return value ?? "Age suitability not verified";
}

function whyMatches(title: CatalogTitle, filters: ParsedSearchCatalogInput): string {
  const reasons = [`${title.durationMinutes} min fits the ${filters.maxDurationMinutes}-minute limit`];
  if (filters.maxAgeRating) {
    reasons.push(
      title.ageRating
        ? `${title.ageRating} is within the ${filters.maxAgeRating} household rating`
        : "age suitability is not verified",
    );
  }
  if (filters.captionsAvailable !== undefined) {
    reasons.push(accessibilityLabel(title.captionsAvailable, "Captions"));
  }
  if (filters.audioDescriptionAvailable !== undefined) {
    reasons.push(accessibilityLabel(title.audioDescriptionAvailable, "Audio description"));
  }
  if (filters.genre) reasons.push(`matches ${filters.genre}`);
  if (filters.query) reasons.push(`matches “${filters.query}”`);
  return `Why it matches: ${reasons.join(" · ")}.`;
}

export default App;
