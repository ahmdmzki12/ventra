/** Formatting helpers shared by every page (ports of the old app.js helpers). */

/** Only http(s) links may become an href; anything else (javascript:, data:) is dropped. */
export function safeUrl(u: unknown): string | null {
  try {
    const x = new URL(String(u));
    return x.protocol === "http:" || x.protocol === "https:" ? x.href : null;
  } catch {
    return null;
  }
}

/** An href for internal paths as they are, for external ones only when safe. */
export const safeHref = (v: string) => (v.startsWith("/") && !v.startsWith("//") ? v : safeUrl(v) ?? "#");

export const rp = (v: unknown) => (v === null || v === undefined || v === "" ? "-" : "Rp " + Number(v).toLocaleString("id-ID"));

export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(document.documentElement.lang === "en" ? "en-GB" : "id-ID", { dateStyle: "medium", timeStyle: "short" }) : "-";

/** Report text can contain raw ISO timestamps ("Terakhir dicek: 2026-12-17T14:06:42.82+00:00"): show local time instead. */
export const isoToLocal = (t: unknown) =>
  String(t ?? "")
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})/g, (m) => when(m))
    .replace(/\b(\d{4,}) IDR\b/g, (_m, n: string) => rp(n));

/** Search snippets arrive as raw markdown (#, |, [...], **); show them as readable plain text. */
export function cleanExcerpt(t: unknown): string {
  // page junk that search engines copy (image captions, carousel counters, 'undefined' from broken page scripts) is not shown
  const x = String(t ?? "")
    .replace(/!\[(?:Image \d+: )?Gambar[^\]]*(?:\]\([^)]*\)|\]|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\b(?:Buka media \d+ di modal|tokopedia-logo|Image \d+:)\s*/gi, " ")
    .replace(/(?:^|\s)-?(?:undefined|NaN|null|Infinity)(?=\s|$|[\]\/.,])/g, " ")
    .replace(/\[(?:\.\.\.|…)\]/g, "…")
    .replace(/[#*_`>|]+/g, " ")
    .replace(/-{3,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return x.length > 320 ? x.slice(0, 317).replace(/\s+\S*$/, "") + "…" : x;
}

export const mmss = (sec: number) => Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");

export interface UserLike {
  name?: string | null;
  email?: string | null;
  is_guest?: boolean;
}
/** What we call the person: the name they chose; the part before @ only when no name was ever set. */
export const displayName = (u: UserLike | null | undefined) => (u?.name || (u?.email ? u.email.split("@")[0] : "") || (u?.is_guest ? (document.documentElement.lang === "en" ? "Guest" : "Tamu") : "")) ?? "";

/** localStorage that never throws (private mode, blocked storage). */
export const LS = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");
