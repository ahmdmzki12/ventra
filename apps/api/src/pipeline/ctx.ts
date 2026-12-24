import type { Config } from "../config/env.js";
import type { Repo } from "../db/repo.js";
import type { Mission } from "../db/schema.js";
import type { Providers } from "../providers/index.js";
import type { FetchedPage } from "../providers/fetcher.js";
import type { ImageInput, Json, Step, ToolSpec } from "../providers/llm.js";
import type { SearchOptions, SearchResult } from "../providers/search.js";
import { BudgetExceeded, Cancelled, FetchError, NeedInput, ProviderError } from "./errors.js";
import { curLang } from "../lib/i18n.js";
import { enforceToolOutput, PROMPT_SECURITY_POLICY, untrustedData } from "../providers/prompt-security.js";

/** English names of the visible mission steps (the code names them in Indonesian, the default language). */
const TASK_EN: Record<string, string> = {
  "Membaca iklan dan mengenali produk": "Reading the ad and identifying the product",
  "Menilai reputasi toko dan pola ulasan": "Assessing store reputation and review patterns",
  "Mencari produk yang sama di toko lain": "Searching other stores for the same product",
  "Memeriksa penjual dari bukti publik": "Checking the seller against public evidence",
  "Menghitung total biaya dan membandingkan penawaran": "Calculating total costs and comparing offers",
  "Menyusun laporan": "Writing the report",
  "Memeriksa laporan": "Checking the report",
  "Memahami tujuan dan menyusun rencana riset": "Understanding the goal and planning the research",
  "Meriset pasar, kompetitor, dan harga": "Researching the market, competitors and prices",
  "Menghitung modal, margin, dan titik impas": "Calculating capital, margin and break-even point",
  "Memeriksa pemasok dari bukti publik": "Checking suppliers against public evidence",
};
const TASK_PREFIX_EN: [string, string][] = [
  ["Memeriksa penjual ", "Checking seller "],
  ["Mencari lagi di toko lain dengan kata kunci ", "Searching other stores again with keywords "],
  ["Mencari lagi di toko lain", "Searching other stores again"],
];
export function taskLabel(label: string): string {
  if (curLang() !== "en") return label;
  if (TASK_EN[label]) return TASK_EN[label]!;
  for (const [id, en] of TASK_PREFIX_EN) if (label.startsWith(id)) return en + label.slice(id.length);
  return label;
}

export const BASE_SYSTEM =
  "You are an extraction component of VENTRA, a research product. " + PROMPT_SECURITY_POLICY + " " +
  "Use only information explicitly present in the data; use null when unknown. Do not guess prices, ratings or identities. " +
  "Reply with exactly one JSON object and nothing else.";

export const untrusted = (s: string) => untrustedData(s);

export function domain(url: string | null | undefined): string {
  try {
    const h = new URL(url ?? "").hostname.toLowerCase();
    return h.startsWith("www.") ? h.slice(4) : h;
  } catch {
    return "";
  }
}

// sites where the page reader always times out (tested Dec 2026): skip it and go straight to the search fallback
export const READER_SKIP = ["shopee.co.id"];

export type Tier = "A_official" | "B_marketplace" | "C_secondary" | "D_unverified" | "user_provided" | (string & {});

export interface Evidence {
  evidence_id: string;
  mission_id: string;
  source_url: string | null;
  upload_id: string | null;
  source_type: string;
  reliability_tier: Tier;
  title: string;
  excerpt: string;
  retrieved_at: string;
  confidence: string;
  limitations: string[];
  [k: string]: unknown;
}

type Kind = "search" | "fetch" | "vision" | "llm";
export type SearchQuery = string | [string, SearchOptions];

/** Everything a pipeline does goes through here: budgets, cancellation, task events, evidence. */
export class Ctx {
  readonly mid: string;
  readonly owner: string;
  readonly evidence = new Map<string, Evidence>();
  /** evidence id -> the full text that was read (excerpts in the DB are capped) */
  readonly fulltext = new Map<string, string>();
  readonly urlEv = new Map<string, string>();
  readonly counts: Record<Kind, number> = { search: 0, fetch: 0, vision: 0, llm: 0 };
  private n = 0;
  /** set by the queue when this process lost the mission's lease (another process took over) */
  stopped = false;

  constructor(
    readonly repo: Repo,
    readonly s: Config,
    readonly prov: Providers,
    readonly m: Mission,
  ) {
    this.mid = m.id;
    this.owner = m.owner;
  }

  /** Clears evidence of an earlier (interrupted) run: a run always starts from scratch. */
  async init() {
    await this.repo.clearEvidence(this.mid);
  }

  private limit(kind: Kind): number {
    return { search: this.s.MISSION_MAX_SEARCHES, fetch: this.s.MISSION_MAX_FETCHES, vision: this.s.MISSION_MAX_VISION_CALLS, llm: this.s.MISSION_MAX_LLM_CALLS }[kind];
  }

  spend(kind: Kind) {
    if (this.counts[kind] >= this.limit(kind)) throw new BudgetExceeded(`mission budget for ${kind} reached`);
    this.counts[kind]++;
  }

  async checkCancelled() {
    if (this.stopped) throw new Cancelled();
    const m = await this.repo.getMissionAny(this.mid);
    if (!m || m.status === "cancelled") throw new Cancelled();
  }

  /** Runs one visible step of the mission (task_started / task_completed / task_failed events). */
  async task<T>(key: string, label: string, fn: () => Promise<T>): Promise<T> {
    label = taskLabel(label);
    await this.checkCancelled();
    await this.repo.addEvent(this.mid, "task_started", { task: key, label });
    let out: T;
    try {
      out = await fn();
    } catch (e) {
      if (!(e instanceof Cancelled || e instanceof NeedInput)) {
        const known = e instanceof ProviderError || e instanceof FetchError || e instanceof BudgetExceeded;
        await this.repo.addEvent(this.mid, "task_failed", { task: key, label, error: known ? String((e as Error).message).slice(0, 200) : "internal error" });
      }
      throw e;
    }
    await this.repo.addEvent(this.mid, "task_completed", { task: key, label });
    return out;
  }

  async addEvidence(o: {
    sourceUrl?: string | null;
    uploadId?: string | null;
    sourceType: string;
    tier: Tier;
    title?: string | null;
    excerpt?: string | null;
    confidence?: string;
    limitations?: string[];
  }): Promise<Evidence> {
    const id = `E${++this.n}`; // numbered synchronously, so parallel callers never share an id
    const e: Evidence = {
      evidence_id: id,
      mission_id: this.mid,
      source_url: o.sourceUrl ?? null,
      upload_id: o.uploadId ?? null,
      source_type: o.sourceType,
      reliability_tier: o.tier,
      title: (o.title ?? "").slice(0, 200),
      excerpt: (o.excerpt ?? "").slice(0, 600),
      retrieved_at: new Date().toISOString(),
      confidence: o.confidence ?? "low",
      limitations: o.limitations ?? [],
    };
    this.evidence.set(id, e);
    if (o.sourceUrl) this.urlEv.set(o.sourceUrl, id);
    await this.repo.addEvidence(this.mid, id, e);
    return e;
  }

  private llm() {
    if (!this.prov.llm) throw new ProviderError("LLM provider not configured");
    return this.prov.llm;
  }

  /** One function-calling turn of the AI agent (counts against the mission's AI budget). */
  async llmTools(system: string, tools: ToolSpec[], history: Step[]): Promise<Step[]> {
    this.spend("llm");
    await this.checkCancelled();
    const llm = this.llm();
    if (!llm.toolTurn) throw new ProviderError("LLM provider does not support tool calls");
    const steps = await llm.toolTurn(`${system}\n\n${PROMPT_SECURITY_POLICY}`, tools, history);
    return enforceToolOutput(steps, tools);
  }

  async llmJson(task: string, system: string, user: string, images?: ImageInput[]): Promise<Json> {
    this.spend("llm");
    if (images?.length) this.spend("vision");
    let last: unknown;
    for (let i = 0; i < 2; i++) {
      // one bounded retry for malformed JSON only
      try {
        return await this.llm().completeJson(task, `${BASE_SYSTEM} ${system}`, user, images);
      } catch (e) {
        last = e;
        if (!(e instanceof ProviderError) || !e.message.includes("JSON")) break;
      }
    }
    throw last;
  }

  private rawSearch(query: string, k: number, opts: SearchOptions = {}): Promise<SearchResult[]> {
    if (!this.prov.search) return Promise.reject(new ProviderError("search provider not configured"));
    return this.prov.search.search(query, { ...opts, maxResults: k });
  }

  private async register(results: SearchResult[]): Promise<Evidence[]> {
    const out: Evidence[] = [];
    for (const r of results) {
      const eid = this.urlEv.get(r.url);
      const ev =
        (eid && this.evidence.get(eid)) ||
        (await this.addEvidence({
          sourceUrl: r.url,
          sourceType: "search_result",
          tier: "D_unverified",
          title: r.title,
          excerpt: r.snippet,
          limitations: ["only a search snippet was read"],
        }));
      if (!this.fulltext.has(ev.evidence_id)) this.fulltext.set(ev.evidence_id, `${r.title}. ${r.snippet}`);
      out.push(ev);
    }
    return out;
  }

  async search(query: string, k = 5, opts: SearchOptions = {}): Promise<Evidence[]> {
    this.spend("search");
    return this.register(await this.rawSearch(query, k, opts));
  }

  /**
   * Several searches at the same time. Returns evidence (one list per query when grouped), the provider errors,
   * and whether the search budget ran out before every query could run.
   */
  async searchMany(queries: SearchQuery[], k = 5): Promise<{ groups: Evidence[][]; flat: Evidence[]; errors: ProviderError[]; budget: boolean }> {
    const allowed: [string, SearchOptions][] = [];
    let budget = false;
    for (const q of queries) {
      try {
        this.spend("search");
        allowed.push(typeof q === "string" ? [q, {}] : q);
      } catch (e) {
        if (!(e instanceof BudgetExceeded)) throw e;
        budget = true;
        break;
      }
    }
    const settled = await Promise.allSettled(allowed.map(([q, o]) => this.rawSearch(q, k, o)));
    const groups: Evidence[][] = [];
    const errors: ProviderError[] = [];
    for (const r of settled) {
      if (r.status === "fulfilled") groups.push(await this.register(r.value));
      else if (r.reason instanceof ProviderError) {
        groups.push([]);
        errors.push(r.reason);
      } else throw r.reason;
    }
    while (groups.length < queries.length) groups.push([]);
    return { groups, flat: groups.flat(), errors, budget };
  }

  async fetch(url: string): Promise<FetchedPage> {
    this.spend("fetch");
    return this.prov.fetcher.fetch(url);
  }

  /** Fetches pages at the same time. Each value is a page or the error for that URL. */
  async fetchMany(urls: string[]): Promise<Map<string, FetchedPage | Error>> {
    const out = new Map<string, FetchedPage | Error>();
    const todo: string[] = [];
    for (const u of urls) {
      try {
        this.spend("fetch");
        todo.push(u);
      } catch (e) {
        if (!(e instanceof BudgetExceeded)) throw e;
        for (const x of urls) if (!todo.includes(x)) out.set(x, e);
        break;
      }
    }
    const res = await Promise.all(
      todo.map((u) =>
        this.prov.fetcher.fetch(u).catch((e: unknown) => {
          if (e instanceof FetchError || e instanceof ProviderError) return e;
          throw e;
        }),
      ),
    );
    todo.forEach((u, i) => out.set(u, res[i]!));
    return out;
  }

  /**
   * Reads a page directly; when the site only serves a JavaScript shell or blocks automatic readers, falls back to
   * the page-reading service. Throws the direct FetchError if both fail.
   * enrich: a marketplace page that gave only structured data (no store block) is also read by the reader, and both
   * texts are kept (the store rating / sold figures live in the rendered page only).
   */
  async readPage(url: string, enrich = false): Promise<FetchedPage> {
    const reader = this.prov.reader;
    let page: FetchedPage;
    try {
      page = await this.fetch(url);
    } catch (direct) {
      if (!(direct instanceof FetchError)) throw direct;
      const host = (() => {
        try {
          return new URL(url).hostname.toLowerCase();
        } catch {
          return "";
        }
      })();
      if (!reader || READER_SKIP.some((h) => host === h || host.endsWith(`.${h}`))) throw direct;
      try {
        this.spend("fetch");
        return await reader.read(url);
      } catch (e) {
        if (e instanceof FetchError || e instanceof BudgetExceeded) throw direct;
        throw e;
      }
    }
    if (enrich && reader && Object.keys(page.structured).length && page.text.length < 4000) {
      try {
        this.spend("fetch");
        const extra = await reader.read(url);
        return { ...page, text: `${page.text}\nIsi halaman: ${extra.text}`, via: "direct+reader" };
      } catch (e) {
        if (!(e instanceof FetchError || e instanceof BudgetExceeded)) throw e;
      }
    }
    return page;
  }

  evidenceBrief(evs: Evidence[], cap = 1800): string {
    return JSON.stringify(
      evs.map((e) => ({ id: e.evidence_id, url: e.source_url, title: e.title, text: (this.fulltext.get(e.evidence_id) ?? e.excerpt).slice(0, cap) })),
    );
  }
}
