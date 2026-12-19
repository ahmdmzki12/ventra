/** Reading numbers the way Indonesian shops write them, and checking that a value really appears in its source text
 *  (anti-hallucination: a number the model "read" is only used when its text is literally in the page). Pure functions. */
import { Decimal } from "./decimal.js";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 'Rp 12.999.000' -> 12999000, '12,5' -> 12.5, 45000 -> 45000. Negative, empty or unreadable -> null. */
export function parseMoney(v: unknown): Decimal | null {
  if (v === null || v === undefined || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? new Decimal(String(v)) : null;
  if (v instanceof Decimal) return v.isNegative() ? null : v;
  const s = String(v).replace(/[^\d.,]/g, "");
  if (!s) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return new Decimal(s.replace(/[.,]/g, ""));
  if (/^\d+[.,]\d{1,2}$/.test(s)) return new Decimal(s.replace(",", "."));
  if (/^\d+$/.test(s)) return new Decimal(s);
  return null;
}

const MULT: Record<string, number> = { rb: 1_000, ribu: 1_000, k: 1_000, jt: 1_000_000, juta: 1_000_000, m: 1_000_000 };

/** Marketplace counts as shown: '10RB+ terjual' -> 10000, '1,2rb' -> 1200, '5 jt' -> 5000000, '1.234' -> 1234.
 *  An integer (a lower bound when the text has '+') or null. */
export function parseCount(v: unknown): number | null {
  if (v === null || v === undefined || typeof v === "boolean") return null;
  if (typeof v === "number") return v >= 0 ? Math.trunc(v) : null;
  const s = String(v).toLowerCase().replace(/\u00a0/g, " ");
  const m = s.match(/(\d+(?:[.,]\d+)*)\s*(rb|ribu|k|jt|juta|m)?\b/);
  if (!m) return null;
  const numText = m[1]!, unit = m[2];
  if (unit) {
    if ((numText.match(/[.,]/g) ?? []).length > 1) return null;
    return new Decimal(numText.replace(",", ".")).times(MULT[unit]!).trunc().toNumber(); // '1,2rb' and '1.2rb' are both 1200
  }
  if (/^\d{1,3}([.,]\d{3})+$/.test(numText)) return Number(numText.replace(/[.,]/g, ""));
  return /^\d+$/.test(numText) ? Number(numText) : null;
}

/** '4,9' / '4.9/5' / 4.9 -> 4.9 when between 0 and 5, else null. */
export function parseRating(v: unknown): Decimal | null {
  if (v === null || v === undefined || typeof v === "boolean") return null;
  const m = String(v).match(/\d+(?:[.,]\d+)?/);
  if (!m) return null;
  const d = new Decimal(m[0].replace(",", "."));
  return d.gte(0) && d.lte(5) ? d : null;
}

const squash = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** True when the value's text as shown (e.g. '10RB+ terjual', '4.9') appears in the source text as whole words
 *  ('mall' does not match inside 'small', '4.9' does not match inside '14.95'). */
export function textPresent(seen: unknown, text: unknown): boolean {
  const a = squash(seen);
  if (!a || a.length > 120) return false;
  return new RegExp("(?<![a-z0-9])" + esc(a) + "(?![a-z0-9]|[.,]\\d)").test(squash(text));
}

/** seen appears (as whole words) within `window` characters of anchor, e.g. a store badge next to the store name.
 *  Short badge words such as 'Mall' also appear in site menus; only the one beside the store counts. */
export function textNear(seen: unknown, anchor: unknown, text: unknown, window = 300): boolean {
  const t = squash(text), a = squash(anchor);
  if (!a || !textPresent(seen, text)) return false;
  for (const m of t.matchAll(new RegExp(esc(a), "g"))) {
    const start = m.index ?? 0;
    if (textPresent(seen, t.slice(Math.max(0, start - window), start + m[0].length + window))) return true;
  }
  return false;
}

/** The parts of a long product page that matter: around the first rupiah price and around the store block. */
export function focusText(text: string | null | undefined, limit = 2600): string {
  const t = text ?? "";
  if (t.length <= limit) return t;
  const parts: string[] = [];
  const m = t.match(/(rp|idr)\s?\.?\s?\d/i);
  if (m?.index !== undefined) parts.push(t.slice(Math.max(0, m.index - 500), m.index + 900));
  for (const pat of [/\bfollow\b|kunjungi toko|pengikut|penilaian toko|\bpenilaian\b/i, /ulasan pembeli|rating\s*[•·]|\bulasan\b/i]) {
    const m2 = t.match(pat);
    if (m2?.index !== undefined) parts.push(t.slice(Math.max(0, m2.index - 250), m2.index + 350));
  }
  return parts.length ? parts.join(" … ").slice(0, limit) : t.slice(0, limit);
}

const IDR_BEFORE = /(rp|idr)\s*\.?\s*$/i;
const IDR_AFTER = /^\s*(rupiah|idr)\b/i;
const NUMBERS = /\d[\d.,]*\d|\d/g;
const excerpt = (t: string, start: number, end: number) => t.slice(Math.max(0, start - 180), end + 180).replace(/\s+/g, " ").trim();

/** The price must literally appear in the evidence text. Returns a short excerpt around it, or null. */
export function priceWindow(price: Decimal, text: string | null | undefined): string | null {
  const t = text ?? "";
  for (const m of t.matchAll(NUMBERS)) {
    const p = parseMoney(m[0]);
    if (p && p.equals(price)) return excerpt(t, m.index!, m.index! + m[0].length);
  }
  return null;
}

/** Like priceWindow, but the number must be written as rupiah ('Rp 1.250.000', 'IDR 1250000', '1.250.000 rupiah').
 *  A price in another currency ('£1,799') is never read as rupiah. */
export function idrPriceWindow(price: Decimal, text: string | null | undefined): string | null {
  const t = text ?? "";
  for (const m of t.matchAll(NUMBERS)) {
    const start = m.index!, end = start + m[0].length, p = parseMoney(m[0]);
    if (p && p.equals(price) && (IDR_BEFORE.test(t.slice(Math.max(0, start - 6), start)) || IDR_AFTER.test(t.slice(end, end + 10)))) {
      return excerpt(t, start, end);
    }
  }
  return null;
}
