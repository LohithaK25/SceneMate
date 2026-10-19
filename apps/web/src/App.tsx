import { useEffect, useRef, useState, type FormEvent } from "react";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  ageRatings,
  createWatchlistOutputSchema,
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

const mcpEndpoint = new URL("/mcp", window.location.origin);
const initialPreferences: HouseholdPreferences = {
  maxAgeRating: "PG",
  captionsRequired: true,
  audioDescriptionRequired: false,
};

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

  function toggleSelected(id: string): void {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((selected) => selected !== id) : [...current, id],
    );
  }

  function reviewWatchlist(): void {
    const titles = results.filter((title) => selectedIds.includes(title.id));
    if (titles.length === 0) {
      setError("Select at least one title to review before adding it.");
      return;
    }
    setError(null);
    setPendingWatchlist({ titles });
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
                <div key={key}><dt>{preferenceLabel(key)}</dt><dd>{String(value)}</dd></div>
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
                        <span>{title.ageRating}</span>
                      </div>
                      <h3>{title.title}</h3>
                      <p>{title.synopsis}</p>
                      <ul className="title-details">
                        <li>{title.durationMinutes} minutes</li>
                        <li>{title.captionsAvailable ? "Captions available" : "No captions"}</li>
                        <li>{title.audioDescriptionAvailable ? "Audio description available" : "No audio description"}</li>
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
                  <li key={title.id}>{title.title} <span>{title.durationMinutes} min · {title.ageRating}</span></li>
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
              <span>{title.durationMinutes} min · {title.ageRating} · {title.genres.join(", ")}</span>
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
    default:
      return key;
  }
}

function isAvailabilityFilter(value: string): value is AvailabilityFilter {
  return availabilityFilters.some((filter) => filter === value);
}

function whyMatches(title: CatalogTitle, filters: ParsedSearchCatalogInput): string {
  const reasons = [`${title.durationMinutes} min fits the ${filters.maxDurationMinutes}-minute limit`];
  if (filters.maxAgeRating) reasons.push(`${title.ageRating} is within the ${filters.maxAgeRating} household rating`);
  if (filters.captionsAvailable !== undefined) {
    reasons.push(filters.captionsAvailable ? "captions are available" : "captions are unavailable");
  }
  if (filters.audioDescriptionAvailable !== undefined) {
    reasons.push(
      filters.audioDescriptionAvailable
        ? "audio description is available"
        : "audio description is unavailable",
    );
  }
  if (filters.genre) reasons.push(`matches ${filters.genre}`);
  if (filters.query) reasons.push(`matches “${filters.query}”`);
  return `Why it matches: ${reasons.join(" · ")}.`;
}

export default App;
