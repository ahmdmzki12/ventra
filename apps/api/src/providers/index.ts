import type { Config } from "../config/env.js";
import { SafeFetcher, type FetchedPage } from "./fetcher.js";
import { AnthropicLLM, GeminiLLM, type LLM } from "./llm.js";
import { BraveSearch, TavilyReader, TavilySearch, type Reader, type Search } from "./search.js";

export * from "./fetcher.js";
export * from "./html.js";
export * from "./llm.js";
export * from "./search.js";

export interface Fetcher {
  fetch(url: string): Promise<FetchedPage>;
}

export interface Providers {
  llm: LLM | null;
  search: Search | null;
  fetcher: Fetcher;
  reader: Reader | null;
}

export function buildLlm(c: Config): LLM | null {
  if (!c.LLM_TEXT_MODEL) return null;
  if (c.LLM_PROVIDER === "gemini" && c.GEMINI_API_KEY) {
    const fallbacks = c.LLM_FALLBACK_MODELS.split(",").map((m) => m.trim());
    return new GeminiLLM(c.GEMINI_API_KEY, c.LLM_TEXT_MODEL, c.LLM_VISION_MODEL, { fallbacks });
  }
  if (c.LLM_PROVIDER === "anthropic" && c.ANTHROPIC_API_KEY) return new AnthropicLLM(c.ANTHROPIC_API_KEY, c.LLM_TEXT_MODEL, c.LLM_VISION_MODEL);
  return null;
}

export function buildSearch(c: Config): Search | null {
  if (c.SEARCH_PROVIDER === "tavily" && c.TAVILY_API_KEY) return new TavilySearch(c.TAVILY_API_KEY);
  if (c.SEARCH_PROVIDER === "brave" && c.BRAVE_SEARCH_API_KEY) return new BraveSearch(c.BRAVE_SEARCH_API_KEY);
  return null;
}

export function buildReader(c: Config): Reader | null {
  if (c.SEARCH_PROVIDER === "tavily" && c.TAVILY_API_KEY && c.PAGE_READER === "tavily") return new TavilyReader(c.TAVILY_API_KEY);
  return null;
}

export function buildProviders(c: Config): Providers {
  return { llm: buildLlm(c), search: buildSearch(c), fetcher: new SafeFetcher(c.URL_FETCH_TIMEOUT_S * 1000), reader: buildReader(c) };
}
