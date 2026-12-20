/**
 * Language of whatever is running right now: an HTTP request (from the X-Ventra-Lang header, the ventra_lang cookie, or
 * Accept-Language) or a mission run (the language saved with the mission when it was created).
 *
 * AsyncLocalStorage carries it through every await, so user-facing text anywhere can be written as
 * tx("Teks Indonesia", "English text") without passing the language around. Indonesian is the default.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { setLangSource } from "@ventra/core";

export type Lang = "id" | "en";

const store = new AsyncLocalStorage<Lang>();

export const asLang = (v: unknown): Lang => (v === "en" ? "en" : "id");
export const curLang = (): Lang => store.getStore() ?? "id";
export const tx = <T>(id: T, en: T): T => (curLang() === "en" ? en : id);

/**
 * A lookup table in both languages that answers in the current one when read: LABEL[status], Object.entries(LABEL), k in LABEL.
 * The English table must have the same keys.
 */
export function bi<T extends Record<string, string>>(id: T, en: { [K in keyof T]: string }): T {
  return new Proxy(id, { get: (target, k) => (curLang() === "en" ? (en as Record<string | symbol, string>)[k] : (target as Record<string | symbol, string>)[k]) });
}

// core (comparison reasons, review findings) writes in the same language
setLangSource(curLang);

/** Runs f (and everything it awaits) in the given language. */
export const withLang = <T>(l: Lang, f: () => T): T => store.run(l, f);
/** Sets the language for the rest of the current async context (a request hook). */
export const enterLang = (l: Lang) => store.enterWith(l);

/** The language a request asks for: explicit header, then the site cookie, then the browser's Accept-Language. */
export function requestLang(headers: Record<string, string | string[] | undefined>, cookies?: Record<string, string | undefined>): Lang {
  const h = headers["x-ventra-lang"];
  if (h === "en" || h === "id") return h;
  const c = cookies?.ventra_lang;
  if (c === "en" || c === "id") return c;
  const al = String(headers["accept-language"] ?? "")
    .split(",")
    .map((p) => p.trim().split(";")[0]!.toLowerCase().split("-")[0])
    .filter(Boolean);
  for (const b of al) {
    if (b === "id" || b === "ms") return "id";
    return "en";
  }
  return "id";
}
