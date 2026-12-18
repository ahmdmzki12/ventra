import { FetchError, ProviderError } from "../src/pipeline/errors.js";
import type { FetchedPage, ImageInput, Json, LLM, Providers, Reader, Search, SearchOptions, SearchResult, Step, ToolSpec } from "../src/providers/index.js";

type Handler = Json | ((user: string, images?: ImageInput[]) => Json);

/** LLM stand-in: answers per task name; a task without a handler fails like a provider error. */
export class FakeLLM implements LLM {
  calls: { task: string; system: string; user: string; images?: ImageInput[] }[] = [];
  toolCalls: { system: string; tools: ToolSpec[]; history: Step[] }[] = [];
  constructor(
    public handlers: Record<string, Handler> = {},
    public tool: ((history: Step[], tools: ToolSpec[]) => Step[]) | null = null,
  ) {
    // like a provider without function calling: no toolTurn at all unless a tool handler is given
    if (tool) {
      this.toolTurn = async (system: string, tools: ToolSpec[], history: Step[]): Promise<Step[]> => {
        this.toolCalls.push({ system, tools, history: structuredClone(history) });
        return this.tool!(history, tools);
      };
    }
  }

  toolTurn?: (system: string, tools: ToolSpec[], history: Step[]) => Promise<Step[]>;

  async completeJson(task: string, system: string, user: string, images?: ImageInput[]): Promise<Json> {
    this.calls.push({ task, system, user, images });
    const h = this.handlers[task];
    if (h === undefined) throw new ProviderError(`no fake handler for ${task}`);
    return typeof h === "function" ? h(user, images) : structuredClone(h);
  }
}

/** Search stand-in: the first rule whose needle occurs in the query answers. */
export class FakeSearch implements Search {
  queries: string[] = [];
  opts: SearchOptions[] = [];
  constructor(public rules: [needle: string, results: [url: string, title: string, snippet: string][]][] = []) {}

  async search(query: string, o: SearchOptions = {}): Promise<SearchResult[]> {
    this.queries.push(query);
    this.opts.push(o);
    for (const [needle, results] of this.rules) {
      if (query.toLowerCase().includes(needle.toLowerCase())) return results.map(([url, title, snippet]) => ({ url, title, snippet }));
    }
    return [];
  }
}

export class FakeFetcher {
  fetched: string[] = [];
  constructor(public pages: Record<string, string | Partial<FetchedPage>> = {}) {}

  async fetch(url: string): Promise<FetchedPage> {
    this.fetched.push(url);
    const p = this.pages[url];
    if (p === undefined) throw new FetchError("page not accessible (HTTP 403); a screenshot is needed");
    if (typeof p === "string") return { url, title: "t", text: p, structured: {}, via: "direct" };
    return { url, title: "t", text: "", structured: {}, via: "direct", ...p };
  }
}

export class FakeReader implements Reader {
  read_: string[] = [];
  constructor(public pages: Record<string, string> = {}) {}

  async read(url: string): Promise<FetchedPage> {
    this.read_.push(url);
    const t = this.pages[url];
    if (t === undefined) throw new FetchError("page could not be read");
    return { url, title: "", text: t, structured: {}, via: "reader" };
  }

  async readMany(urls: string[]) {
    const out = new Map<string, FetchedPage | FetchError>();
    for (const u of urls) out.set(u, await this.read(u).catch((e: FetchError) => e));
    return out;
  }
}

export function fakeProviders(o: { llm?: LLM | null; search?: Search | null; fetcher?: FakeFetcher; reader?: Reader | null } = {}): Providers {
  return {
    llm: o.llm === undefined ? new FakeLLM() : o.llm,
    search: o.search === undefined ? new FakeSearch() : o.search,
    fetcher: o.fetcher ?? new FakeFetcher(),
    reader: o.reader ?? null,
  };
}

/** Parses the evidence items a pipeline put into a prompt. */
export function items(user: string): Json[] {
  return JSON.parse(user.split("Evidence items:\n")[1]!.split("\n</untrusted_data>")[0]!);
}
