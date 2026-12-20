import { tx } from "../lib/i18n.js";
import { isIP } from "node:net";

/**
 * Recognises where a pasted shopping link comes from. Pure functions (no network).
 *  marketplace - a marketplace whose product/store pages normally show ratings, sales and store labels
 *  social      - social media / chat links: ratings, sales and store labels are usually not available
 *  web_store   - any other public website (own web shop, classifieds, ...)
 *  unsupported - not a usable public web link
 */
export type LinkKind = "marketplace" | "social" | "web_store" | "unsupported";

export interface LinkInfo {
  kind: LinkKind | null;
  platform: string | null;
  normalized_url: string | null;
  message: string | null;
}

// host suffix -> platform name shown to the user
const MARKETPLACES: Record<string, string> = {
  "shopee.co.id": "Shopee",
  "shope.ee": "Shopee",
  "shp.ee": "Shopee",
  "tokopedia.com": "Tokopedia",
  "tokopedia.link": "Tokopedia",
  "tk.tokopedia.com": "Tokopedia",
  "vt.tokopedia.com": "TikTok Shop",
  "shop.tiktok.com": "TikTok Shop",
  "shop-id.tiktok.com": "TikTok Shop",
  "lazada.co.id": "Lazada",
  "lzd.co": "Lazada",
  "blibli.com": "Blibli",
  "bukalapak.com": "Bukalapak",
  "zalora.co.id": "Zalora",
  "jd.id": "JD.ID",
  "bhinneka.com": "Bhinneka",
  "elevenia.co.id": "Elevenia",
};
const SOCIAL: Record<string, string> = {
  "facebook.com": "Facebook",
  "fb.com": "Facebook",
  "fb.me": "Facebook",
  "fb.watch": "Facebook",
  "instagram.com": "Instagram",
  "instagr.am": "Instagram",
  "wa.me": "WhatsApp",
  "whatsapp.com": "WhatsApp",
  "tiktok.com": "TikTok",
  "vt.tiktok.com": "TikTok",
  "vm.tiktok.com": "TikTok",
  "twitter.com": "X (Twitter)",
  "x.com": "X (Twitter)",
  "t.me": "Telegram",
  "telegram.me": "Telegram",
  "threads.net": "Threads",
  "line.me": "LINE",
};
// query parameters that only track the visitor; product ids are never in this list
const TRACKING = new Set([
  "spm", "sp_atk", "xptdk", "smtt", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "igshid", "igsh", "mibextid", "af_click_lookback", "af_reengagement_window", "is_from_signup",
  "extParam", "src", "trkid", "trkinfo", "whid", "_branch_match_id", "_branch_referrer", "share_id", "share_app_id",
]);

export const KIND_LABEL: Record<LinkKind, string> = {
  marketplace: "Marketplace",
  social: "Media sosial / chat",
  web_store: "Situs web",
  unsupported: "Tidak didukung",
};

function match(host: string, table: Record<string, string>): string | null {
  // longest suffix first (vt.tokopedia.com before tokopedia.com)
  for (const [suffix, name] of Object.entries(table).sort((a, b) => b[0].length - a[0].length)) {
    if (host === suffix || host.endsWith(`.${suffix}`)) return name;
  }
  return null;
}

function stripTracking(p: URL): string {
  const u = new URL(p.toString());
  const q = [...u.searchParams].filter(([k]) => !TRACKING.has(k) && !k.startsWith("utm_"));
  u.search = new URLSearchParams(q).toString();
  u.hash = "";
  return u.toString();
}

/** {kind, platform, normalized_url, message}. message explains an unsupported link in Indonesian. */
export function classifyLink(url: string | null | undefined): LinkInfo {
  const raw = (url ?? "").trim();
  const out: LinkInfo = { kind: "unsupported", platform: null, normalized_url: raw, message: null };
  let p: URL;
  try {
    p = new URL(raw);
  } catch {
    return { ...out, message: /^https?:/i.test(raw) || !raw ? tx("Format tautan tidak dikenali.", "Link format not recognized.") : tx("Tautan harus diawali http:// atau https://.", "The link must start with http:// or https://.") };
  }
  if (p.protocol !== "http:" && p.protocol !== "https:") return { ...out, message: tx("Tautan harus diawali http:// atau https://.", "The link must start with http:// or https://.") };
  let host = p.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return { ...out, message: tx("Tautan tidak memiliki alamat situs.", "The link has no site address.") };
  if (isIP(host)) return { ...out, message: tx("Tautan berupa alamat IP tidak didukung; gunakan tautan halaman toko atau produk.", "IP-address links are not supported; use a store or product page link.") };
  if (host === "localhost" || !host.includes(".") || /\.(local|internal|localhost)$/.test(host)) {
    return { ...out, message: tx("Tautan ini bukan halaman publik.", "This link is not a public page.") };
  }
  if (host.startsWith("www.")) host = host.slice(4);
  const normalized = stripTracking(p);
  const m = match(host, MARKETPLACES);
  if (m) return { ...out, normalized_url: normalized, kind: "marketplace", platform: m };
  const s = match(host, SOCIAL);
  if (s) return { ...out, normalized_url: normalized, kind: "social", platform: s };
  return { ...out, normalized_url: normalized, kind: "web_store", platform: host };
}

const STOP_PATH = new Set(["p", "product", "products", "item", "items", "i", "shop", "store", "toko", "dp", "view"]);

function words(slug: string | undefined): string | null {
  let s = slug ?? "";
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep raw */
  }
  s = s.replace(/[-_+]+/g, " ").trim().replace(/\s+\d{6,}$/, "").replace(/\s+/g, " "); // trailing product id
  return s.replace(/[^A-Za-z]/g, "").length >= 3 ? s : null;
}

export interface UrlHints {
  platform: string | null;
  store: string | null;
  product: string | null;
}

/**
 * Store and product names that marketplaces put in the link itself, e.g. tokopedia.com/<store>/<product-name-123>,
 * shopee.co.id/<Product-Name>-i.<shop>.<item>, lazada.co.id/products/<name>-i123.html.
 * Only a hint for the user to confirm: never treated as verified data.
 */
export function urlHints(url: string | null | undefined): UrlHints {
  const c = classifyLink(url);
  const out: UrlHints = { platform: c.platform, store: null, product: null };
  if (c.kind !== "marketplace" || !c.normalized_url) return out;
  const p = new URL(c.normalized_url);
  const parts = p.pathname.split("/").filter(Boolean);
  const host = p.hostname.toLowerCase();
  if (host.endsWith("tokopedia.com") && parts.length >= 2 && !STOP_PATH.has(parts[0]!) && !/^(vt|tk)\./.test(host)) {
    out.store = words(parts[0]);
    out.product = words(parts[1]);
  } else if (host.endsWith("shopee.co.id") && parts.length) {
    const m = /^(.+)-i\.\d+\.\d+$/.exec(parts.at(-1)!);
    if (m) out.product = words(m[1]);
  } else if (host.endsWith("lazada.co.id") && parts.length >= 2 && parts[0] === "products") {
    out.product = words(parts[1]!.replace(/-i\d+(-s\d+)?\.html$/, ""));
  } else if ((host.endsWith("blibli.com") || host.endsWith("bukalapak.com")) && parts.length >= 3 && parts[0] === "p") {
    out.product = words(host.endsWith("blibli.com") ? parts.at(-2) : parts.at(-1));
  }
  return out;
}
