import { validatePublicUrl, UnsafeUrl, systemResolver, type Resolver } from "../lib/safe-url.js";
import { FetchError, ProviderError } from "../pipeline/errors.js";
import type { FetchedPage } from "./fetcher.js";
import { cleanMarkdown } from "./html.js";
import { errName, postJson, type FetchFn, type Json } from "./llm.js";

export interface SearchResult {
  url: string;
  title: string;
  snippet: string;
}

export interface SearchOptions {
  maxResults?: number;
  includeDomains?: string[];
  country?: string;
  /** "advanced" digs deeper into each page (finds marketplace listings the basic index misses; costs more credits) */
  depth?: "basic" | "advanced";
}

export interface Search {
  search(query: string, o?: SearchOptions): Promise<SearchResult[]>;
}

export class TavilySearch implements Search {
  static URL = "https://api.tavily.com/search";
  constructor(
    private readonly key: string,
    private readonly o: { fetch?: FetchFn; timeoutMs?: number } = {},
  ) {}

  async search(query: string, s: SearchOptions = {}): Promise<SearchResult[]> {
    const body: Json = { query, max_results: s.maxResults ?? 5, search_depth: s.depth === "advanced" ? "advanced" : "basic" };
    if (s.includeDomains?.length) body.include_domains = [...s.includeDomains];
    if (s.country) body.country = s.country; // boosts results from that country (e.g. "indonesia")
    let r;
    try {
      r = await postJson(this.o.fetch ?? fetch, TavilySearch.URL, { Authorization: `Bearer ${this.key}` }, body, this.o.timeoutMs ?? 30_000);
    } catch (e) {
      throw new ProviderError(`search request failed (${errName(e)})`);
    }
    if (r.status >= 400) throw new ProviderError(`search provider returned HTTP ${r.status}`);
    const res = (r.body as { results?: unknown })?.results;
    if (res !== undefined && !Array.isArray(res)) throw new ProviderError("search response was not understood");
    return ((res ?? []) as Json[])
      .filter((x) => x && typeof x.url === "string" && x.url)
      .map((x) => ({ url: String(x.url), title: String(x.title ?? ""), snippet: cleanMarkdown(String(x.content ?? "")) }));
  }
}

export class BraveSearch implements Search {
  static URL = "https://api.search.brave.com/res/v1/web/search";
  constructor(
    private readonly key: string,
    private readonly o: { fetch?: FetchFn; timeoutMs?: number } = {},
  ) {}

  async search(query: string, s: SearchOptions = {}): Promise<SearchResult[]> {
    let q = query;
    if (s.includeDomains?.length) q += ` (${s.includeDomains.map((d) => `site:${d}`).join(" OR ")})`;
    const params = new URLSearchParams({ q, count: String(s.maxResults ?? 5) });
    if (s.country) {
      params.set("country", "ID");
      params.set("search_lang", "id");
    }
    let r: Response;
    let body: unknown;
    try {
      r = await (this.o.fetch ?? fetch)(`${BraveSearch.URL}?${params}`, {
        headers: { "X-Subscription-Token": this.key, Accept: "application/json" },
        signal: AbortSignal.timeout(this.o.timeoutMs ?? 30_000),
      });
      body = r.status < 400 ? await r.json().catch(() => null) : null;
    } catch (e) {
      throw new ProviderError(`search request failed (${errName(e)})`);
    }
    if (r.status >= 400) throw new ProviderError(`search provider returned HTTP ${r.status}`);
    const res = (body as { web?: { results?: unknown } } | null)?.web?.results ?? [];
    if (!Array.isArray(res)) throw new ProviderError("search response was not understood");
    return (res as Json[])
      .filter((x) => x && typeof x.url === "string" && x.url)
      .map((x) => ({ url: String(x.url), title: String(x.title ?? ""), snippet: cleanMarkdown(String(x.description ?? "")) }));
  }
}

const urlKey = (u: unknown) => {
  let s = String(u ?? "");
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep raw */
  }
  return s.trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();
};

export interface Reader {
  read(url: string): Promise<FetchedPage>;
  readMany(urls: string[]): Promise<Map<string, FetchedPage | FetchError>>;
}

/**
 * Reads a public page through Tavily Extract (Tavily's own crawler) when the page cannot be read directly, e.g.
 * marketplace pages rendered with JavaScript. Only public URLs are sent.
 */
export class TavilyReader implements Reader {
  static URL = "https://api.tavily.com/extract";
  constructor(
    private readonly key: string,
    private readonly o: { fetch?: FetchFn; timeoutMs?: number; resolver?: Resolver } = {},
  ) {}

  private async call(urls: string[]): Promise<Json[]> {
    const r = await postJson(
      this.o.fetch ?? fetch,
      TavilyReader.URL,
      { Authorization: `Bearer ${this.key}` },
      { urls, extract_depth: "advanced" },
      this.o.timeoutMs ?? 25_000,
    );
    if (r.status >= 400) throw new FetchError(`page reader returned HTTP ${r.status}`);
    const res = (r.body as { results?: unknown } | null)?.results;
    return Array.isArray(res) ? (res as Json[]).filter((x) => x && typeof x === "object") : [];
  }

  async readMany(urls: string[]): Promise<Map<string, FetchedPage | FetchError>> {
    const out = new Map<string, FetchedPage | FetchError>();
    const ok: string[] = [];
    for (const u of urls) {
      try {
        await validatePublicUrl(u, this.o.resolver ?? systemResolver);
        ok.push(u);
      } catch (e) {
        out.set(u, new FetchError(`URL not allowed: ${e instanceof UnsafeUrl ? e.message : "error"}`));
      }
    }
    if (!ok.length) return out;
    let res: Json[];
    try {
      res = await this.call(ok);
    } catch (e) {
      for (const u of ok) out.set(u, e instanceof FetchError ? e : new FetchError(`page reader failed (${errName(e)})`));
      return out;
    }
    // the service may echo a URL slightly differently (encoding, trailing slash): match on a normalised form
    const got = new Map(res.map((x) => [urlKey(x.url), cleanMarkdown(String(x.raw_content ?? ""))]));
    for (const u of ok) {
      const t = got.get(urlKey(u)) ?? "";
      out.set(u, t.length >= 80 ? { url: u, title: "", text: t.slice(0, 20_000), structured: {}, via: "reader" } : new FetchError("page could not be read"));
    }
    return out;
  }

  async read(url: string): Promise<FetchedPage> {
    try {
      await validatePublicUrl(url, this.o.resolver ?? systemResolver);
    } catch (e) {
      throw new FetchError(`URL not allowed: ${e instanceof UnsafeUrl ? e.message : "error"}`);
    }
    let res: Json[];
    try {
      res = await this.call([url]);
    } catch (e) {
      if (e instanceof FetchError) throw e;
      throw new FetchError(`page reader failed (${errName(e)})`);
    }
    const text = cleanMarkdown(String(res[0]?.raw_content ?? ""));
    if (text.length < 80) throw new FetchError("page could not be read (the site may require login)");
    return { url, title: "", text: text.slice(0, 20_000), structured: {}, via: "reader" };
  }
}
