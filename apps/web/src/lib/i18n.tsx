/**
 * Interface language. The first visit follows the browser/phone language (Indonesian or Malay -> Indonesian, anything else ->
 * English); a choice made with the language button is remembered on this device. Indonesian stays the default for everything
 * not translated yet.
 *
 * Text is written where it is used, both languages side by side: t("Masuk", "Sign in").
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LS } from "./format";

export type Lang = "id" | "en";
const KEY = "ventra_lang";

export function hasSavedLanguagePreference(): boolean {
  const saved = LS.get(KEY);
  return saved === "id" || saved === "en";
}

function detect(): Lang {
  const saved = LS.get(KEY);
  if (saved === "id" || saved === "en") return saved;
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || "id"];
  for (const p of prefs) {
    const base = p.toLowerCase().split("-")[0];
    if (base === "id" || base === "ms") return "id";
    if (base) return "en";
  }
  return "id";
}

let current: Lang = detect();
// set right away (format.ts reads it for dates) and again on every change, before the re-render
document.documentElement.lang = current;

/** The language right now, for code outside React components (toasts, dialogs, fixed tables). */
export const lang = () => current;
/** Picks the text for the current language outside a component. Inside one, use useT() so it re-renders on change. */
export const tr = <T,>(id: T, en: T): T => (current === "en" ? en : id);

type Ctx = { lang: Lang; setLang: (l: Lang) => void };
const LangCtx = createContext<Ctx>({ lang: current, setLang: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [l, setL] = useState<Lang>(current);
  useEffect(() => {
    document.documentElement.lang = l;
    // the server reads this for requests without the header (sign-in redirects, email links)
    document.cookie = `ventra_lang=${l}; path=/; max-age=31536000; samesite=lax` + (location.protocol === "https:" ? "; secure" : "");
  }, [l]);
  const setLang = (n: Lang) => {
    current = n;
    document.documentElement.lang = n;
    LS.set(KEY, n);
    setL(n);
  };
  return <LangCtx.Provider value={{ lang: l, setLang }}>{children}</LangCtx.Provider>;
}

export const useLang = () => useContext(LangCtx);

/** t(indonesian, english): the text for the current language; the component re-renders when the language changes. */
export function useT() {
  const { lang: l } = useContext(LangCtx);
  return <T,>(id: T, en: T): T => (l === "en" ? en : id);
}

/** A lookup table in both languages: reads come from the current language's table (same keys in both). */
export function bi<T extends Record<string, unknown>>(id: T, en: { [K in keyof T]: T[K] }): T {
  return new Proxy(id, { get: (target, k) => (current === "en" ? (en as Record<string | symbol, unknown>) : (target as Record<string | symbol, unknown>))[k] }) as T;
}

/** Number formatting for the current language (Rupiah amounts keep the Indonesian style either way). */
export const numLocale = () => (current === "en" ? "en-US" : "id-ID");
