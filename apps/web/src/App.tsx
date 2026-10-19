import { useEffect, useRef, useState, type FormEvent } from "react";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { searchCatalogOutputSchema } from "@scene-mate/shared";

const mcpEndpoint = new URL("/mcp", window.location.origin);

function App() {
  const clientRef = useRef<Client | null>(null);
  const [connected, setConnected] = useState(false);
  const [tools, setTools] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [results, setResults] = useState<ReturnType<typeof searchCatalogOutputSchema.parse>["results"]>([]);
  const [toolResponse, setToolResponse] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let active = true;
    const transport = new StreamableHTTPClientTransport(mcpEndpoint);
    const client = new Client({ name: "scene-mate-web", version: "0.1.0" });
    clientRef.current = client;

    async function connect(): Promise<void> {
      try {
        await client.connect(transport);
        const { tools: availableTools } = await client.listTools();
        if (active) {
          setTools(availableTools.map((tool) => tool.name));
          setConnected(true);
        }
      } catch (caught) {
        if (active) {
          setError(caught instanceof Error ? caught.message : "Could not connect to MCP server.");
        }
      }
    }

    void connect();

    return () => {
      active = false;
      if (clientRef.current === client) {
        clientRef.current = null;
      }
      void client.close();
    };
  }, []);

  async function handleSearch(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const client = clientRef.current;
    if (!client || !connected) {
      setError("The MCP client is not connected yet.");
      return;
    }

    setSearching(true);
    setError(null);
    try {
      const response = await client.callTool({
        name: "search_catalog",
        arguments: {
          query,
          ...(genre ? { genre } : {}),
        },
      }, CallToolResultSchema);
      if (response.isError) {
        throw new Error("The MCP server reported a catalog tool error.");
      }
      const structured = searchCatalogOutputSchema.parse(response.structuredContent);
      setResults(structured.results);
      setToolResponse(response);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Catalog search failed.");
      setResults([]);
      setToolResponse(null);
    } finally {
      setSearching(false);
    }
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SceneMate home">
          <span className="brand-mark">S</span>
          <span>SceneMate</span>
        </a>
        <div className={`connection ${connected ? "is-connected" : ""}`}>
          <span className="connection-dot" />
          {connected ? "MCP connected" : "Connecting to MCP"}
        </div>
      </header>

      <section className="hero">
        <p className="eyebrow">Your next watch, together</p>
        <h1>Find something<br />worth staying in for.</h1>
        <p className="hero-copy">
          A little help picking the perfect movie night. Search our demo catalog through a real
          Model Context Protocol connection.
        </p>
      </section>

      <section className="discovery-card" aria-labelledby="search-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Explore the catalog</p>
            <h2 id="search-heading">What are you in the mood for?</h2>
          </div>
          <span className="tool-pill">
            <span className="tool-indicator" />
            {tools.includes("search_catalog") ? "search_catalog ready" : "Loading tool"}
          </span>
        </div>

        <form className="search-form" onSubmit={handleSearch}>
          <label className="query-field">
            <span>Title, theme, or keyword</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Try “adventure” or “stars”"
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
              ].map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={!connected || searching}>
            {searching ? "Searching…" : "Find a watch"}
            {!searching && <span aria-hidden="true">↗</span>}
          </button>
        </form>

        {error && <p className="error-message" role="alert">{error}</p>}
      </section>

      {results.length > 0 && (
        <section className="results-section" aria-live="polite">
          <div className="results-heading">
            <div>
              <p className="eyebrow">Made for your watchlist</p>
              <h2>{results.length} {results.length === 1 ? "story" : "stories"} to explore</h2>
            </div>
            <span className="result-count">01 — {String(results.length).padStart(2, "0")}</span>
          </div>
          <div className="title-grid">
            {results.map((item, index) => (
              <article className="title-card" key={item.id}>
                <div className={`poster poster-${index % 4}`}>
                  <span>{item.genre}</span>
                  <strong>{item.title.split(" ").map((word) => word[0]).join("")}</strong>
                  <small>{item.year}</small>
                </div>
                <div className="title-copy">
                  <div className="title-meta"><span>{item.genre}</span><span>{item.year}</span></div>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {toolResponse !== null && (
        <details className="response-panel">
          <summary>View actual MCP tool response</summary>
          <pre>{JSON.stringify(toolResponse, null, 2)}</pre>
        </details>
      )}

      <footer className="footer">
        <span>Made for the moments you watch together.</span>
        <span className="protocol-label">Model Context Protocol · Streamable HTTP</span>
      </footer>
    </main>
  );
}

export default App;
