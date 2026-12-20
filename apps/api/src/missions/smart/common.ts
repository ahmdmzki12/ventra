import { CAUTION, Decimal, HIGH_RISK, INSUFFICIENT, LOWER_RISK, type RiskStatus } from "@ventra/core";
import { domain, READER_SKIP } from "../../pipeline/ctx.js";
import { classifyLink } from "../link-source.js";
import { bi, tx } from "../../lib/i18n.js";

export const LABEL: Record<RiskStatus, string> = bi(
  { [LOWER_RISK]: "RISIKO LEBIH RENDAH", [CAUTION]: "WASPADA", [HIGH_RISK]: "RISIKO TINGGI", [INSUFFICIENT]: "INFORMASI BELUM CUKUP" } as Record<RiskStatus, string>,
  { [LOWER_RISK]: "LOWER RISK", [CAUTION]: "CAUTION", [HIGH_RISK]: "HIGH RISK", [INSUFFICIENT]: "NOT ENOUGH INFORMATION" } as Record<RiskStatus, string>,
);

// the rule engine (core) speaks English codes/sentences; users read them in their language
const REASON_ID = bi(
  {
    "not enough independent evidence to assess": "bukti independen belum cukup untuk menilai",
    "payment protection not documented": "perlindungan pembayaran tidak terdokumentasi",
    "price plausibility not established": "kewajaran harga belum bisa dipastikan",
    "no serious indicators found in the sources checked": "tidak ditemukan indikator serius di sumber yang diperiksa",
    "high risk": "berisiko tinggi",
    "known unavailable": "diketahui tidak tersedia",
  } as Record<string, string>,
  {
    "not enough independent evidence to assess": "not enough independent evidence to assess",
    "payment protection not documented": "payment protection not documented",
    "price plausibility not established": "whether the price is reasonable could not be established",
    "no serious indicators found in the sources checked": "no serious indicators found in the sources checked",
    "high risk": "high risk",
    "known unavailable": "known to be unavailable",
  },
);

export const CATALOG: Record<string, ["negative" | "positive", "low" | "medium" | "high"]> = {
  independent_scam_reports: ["negative", "high"],
  seller_identity_inconsistent: ["negative", "medium"],
  no_verifiable_presence: ["negative", "medium"],
  contact_info_inconsistent: ["negative", "medium"],
  price_far_below_market: ["negative", "medium"],
  off_platform_payment_requested: ["negative", "medium"],
  urgency_pressure_language: ["negative", "low"],
  no_warranty_or_return_info: ["negative", "low"],
  established_store_presence: ["positive", "low"],
  marketplace_buyer_protection_documented: ["positive", "low"],
  authorized_reseller_listed_by_brand: ["positive", "low"],
  consistent_cross_source_identity: ["positive", "low"],
};

/**
 * Store-reputation indicators are computed in code (core/reviews) from data read off the listing itself, never proposed
 * by the model. All are 'low': a rating or a label alone never makes a seller 'lower risk'.
 */
export const STORE_CATALOG: Record<string, "negative" | "positive"> = {
  price_far_above_market: "negative",
  store_rating_low: "negative",
  low_rating: "negative",
  few_reviews_high_rating: "negative",
  reviews_exceed_sales: "negative",
  duplicate_reviews: "negative",
  generic_short_reviews: "negative",
  new_store_high_volume: "negative",
  new_store: "negative",
  strong_review_volume: "positive",
  strong_store_rating: "positive",
  long_store_history: "positive",
  official_store_label: "positive",
};

export const IND_LABEL: Record<string, string> = bi(
  {
  independent_scam_reports: "Ada laporan penipuan dari sumber independen",
  seller_identity_inconsistent: "Identitas penjual tidak konsisten antar sumber",
  no_verifiable_presence: "Tidak ditemukan jejak publik yang dapat diperiksa",
  contact_info_inconsistent: "Informasi kontak tidak konsisten",
  price_far_below_market: "Harga jauh di bawah harga pasar pembanding",
  off_platform_payment_requested: "Pembayaran diminta di luar perlindungan platform",
  urgency_pressure_language: "Bahasa yang menekan pembeli untuk segera membayar",
  no_warranty_or_return_info: "Tidak ada informasi garansi atau retur",
  established_store_presence: "Toko memiliki jejak publik yang konsisten",
  marketplace_buyer_protection_documented: "Perlindungan pembeli platform terdokumentasi",
  authorized_reseller_listed_by_brand: "Tercantum sebagai reseller resmi oleh merek",
  consistent_cross_source_identity: "Identitas konsisten di beberapa sumber",
  price_far_above_market: "Harga jauh di atas harga pasar produk sejenis",
  store_rating_low: "Rating toko lebih rendah dari umumnya",
  low_rating: "Rating produk rendah",
  few_reviews_high_rating: "Rating tinggi tetapi ulasannya sangat sedikit",
  reviews_exceed_sales: "Jumlah ulasan tidak konsisten dengan jumlah terjual",
  duplicate_reviews: "Banyak ulasan yang isinya sama persis",
  generic_short_reviews: "Ulasan sangat singkat dan seragam",
  new_store_high_volume: "Toko baru dengan angka penjualan sangat tinggi",
  new_store: "Toko baru bergabung",
  strong_review_volume: "Rating produk didukung banyak ulasan",
  strong_store_rating: "Rating toko tinggi dari banyak penilaian",
  long_store_history: "Toko sudah lama aktif di platform",
  official_store_label: "Berlabel toko resmi/terkurasi platform",
  } as Record<string, string>,
  {
    independent_scam_reports: "Fraud reports from independent sources",
    seller_identity_inconsistent: "Seller identity is inconsistent across sources",
    no_verifiable_presence: "No checkable public footprint found",
    contact_info_inconsistent: "Contact information is inconsistent",
    price_far_below_market: "Price far below comparable market prices",
    off_platform_payment_requested: "Payment requested outside the platform's protection",
    urgency_pressure_language: "Language pressuring the buyer to pay quickly",
    no_warranty_or_return_info: "No warranty or return information",
    established_store_presence: "The store has a consistent public footprint",
    marketplace_buyer_protection_documented: "Platform buyer protection documented",
    authorized_reseller_listed_by_brand: "Listed as an authorized reseller by the brand",
    consistent_cross_source_identity: "Identity consistent across several sources",
    price_far_above_market: "Price far above similar products on the market",
    store_rating_low: "Store rating lower than usual",
    low_rating: "Low product rating",
    few_reviews_high_rating: "High rating but very few reviews",
    reviews_exceed_sales: "Review count inconsistent with units sold",
    duplicate_reviews: "Many word-for-word identical reviews",
    generic_short_reviews: "Very short, uniform reviews",
    new_store_high_volume: "New store with very high sales numbers",
    new_store: "Recently joined store",
    strong_review_volume: "Product rating backed by many reviews",
    strong_store_rating: "High store rating from many reviews",
    long_store_history: "Store active on the platform for a long time",
    official_store_label: "Labelled as an official/curated store by the platform",
  },
);

/** Which listing fields a positive finding rests on: it only counts when every one of them was verified on the page. */
export const POSITIVE_BASIS: Record<string, string[]> = {
  strong_review_volume: ["p.rating", "p.review_count"],
  strong_store_rating: ["s.rating", "s.rating_count"],
  long_store_history: ["s.joined"],
  official_store_label: ["s.label"],
};

export const COND = new Set(["new", "used", "refurbished", "unknown"]);
export const COND_ID: Record<string, string> = bi(
  { new: "baru", used: "bekas", refurbished: "rekondisi", unknown: "belum diketahui" } as Record<string, string>,
  { new: "new", used: "used", refurbished: "refurbished", unknown: "not known yet" },
);
export const PAY_ID: Record<string, string> = bi(
  {
    unknown: "belum diketahui",
    marketplace_checkout: "checkout marketplace",
    bank_transfer: "transfer bank langsung",
    cod: "bayar di tempat (COD)",
    ewallet: "dompet digital langsung",
    other: "cara lain",
  } as Record<string, string>,
  {
    unknown: "not known yet",
    marketplace_checkout: "marketplace checkout",
    bank_transfer: "direct bank transfer",
    cod: "cash on delivery (COD)",
    ewallet: "direct e-wallet",
    other: "another method",
  },
);
export const MATCH_ID: Record<string, string> = bi(
  { identical: "identik", equivalent: "setara", possible: "mungkin cocok", rejected: "tidak cocok" } as Record<string, string>,
  { identical: "identical", equivalent: "equivalent", possible: "possible match", rejected: "not a match" },
);
export const ATTR_ID: Record<string, string> = bi(
  { brand: "merek", model: "model", storage: "penyimpanan", ram: "RAM", condition: "kondisi" } as Record<string, string>,
  { brand: "brand", model: "model", storage: "storage", ram: "RAM", condition: "condition" },
);
export const STATUS_ID: Record<string, string> = bi(
  {
    verified: "terbaca di halaman sumber",
    unverified: "dari screenshot, belum dapat diverifikasi",
    user_provided: "diisi pengguna, belum diverifikasi",
  } as Record<string, string>,
  {
    verified: "read on the source page",
    unverified: "from a screenshot, not verifiable yet",
    user_provided: "entered by the user, not verified",
  },
);
export const CATS = new Set(["phone", "laptop", "generic"]);
export const PAY = new Set(["unknown", "marketplace_checkout", "bank_transfer", "cod", "ewallet", "other"]);
export const CLASS_ORDER: Record<string, number> = { identical: 0, equivalent: 1, possible: 2, rejected: 3 };

export function reasonId(r: unknown): string {
  const s = String(r);
  if (s in REASON_ID) return REASON_ID[s]!;
  if (s.startsWith("match class")) return tx("produk tidak cukup mirip", "product not similar enough");
  return IND_LABEL[s] ?? s;
}

/** A short clean string, or null for empty / 'unknown' / 'null'. */
export function str(v: unknown, n = 120): string | null {
  if (v === null || v === undefined || v === "" || v === "unknown" || v === "null") return null;
  if (typeof v === "object") return null;
  const s = String(v).trim().slice(0, n);
  return s || null;
}

/** Decimal as a plain string: "45000", "33.33". */
export function fmt(d: Decimal | number | string | null | undefined): string | null {
  if (d === null || d === undefined) return null;
  const x = new Decimal(String(d));
  return x.isInteger() ? x.toFixed(0) : x.toString();
}

/** "Rp 1.250.000" (whole rupiah, cut towards zero like Python's int()). */
export function rp(d: Decimal | number | string | null | undefined): string {
  if (d === null || d === undefined) return tx("belum diketahui", "not known yet");
  const n = new Decimal(String(d)).trunc().toFixed(0);
  return `Rp ${n.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

/** Evidence ids in their numeric order (E2 before E10). */
export const byEvidenceNumber = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));
export const sortIds = (ids: Iterable<string>) => [...new Set(ids)].sort(byEvidenceNumber);

// ---------------- which pages can carry an offer ----------------
export const MARKET_DOMAINS = ["tokopedia.com", "shopee.co.id", "lazada.co.id", "blibli.com", "bukalapak.com", "zalora.co.id"];
export const MARKET_HOSTS: Record<string, string> = {
  Tokopedia: "tokopedia.com",
  Shopee: "shopee.co.id",
  Lazada: "lazada.co.id",
  Blibli: "blibli.com",
  Bukalapak: "bukalapak.com",
};
export const PLATFORMS_SEEN = ["Tokopedia", "Shopee", "Lazada", "Blibli", "Bukalapak", "TikTok Shop"];
export const PLATFORM_NAMES = new Set([
  "tokopedia", "shopee", "lazada", "blibli", "bukalapak", "zalora", "tiktok shop", "tokopedia.com", "shopee.co.id",
  "lazada.co.id", "blibli.com", "bukalapak.com", "zalora.co.id",
]);

const safeUrl = (url: string | null | undefined): URL | null => {
  try {
    return new URL(url ?? "");
  } catch {
    return null;
  }
};
export const pathOf = (url: string | null | undefined) => safeUrl(url)?.pathname ?? "";
export const hostOf = (url: string | null | undefined) => (safeUrl(url)?.hostname ?? "").toLowerCase();

/** Why a page could not be read, in plain words. */
export function fetchReason(e: unknown): string {
  const t = String((e as Error)?.message ?? e);
  const m = /HTTP (\d{3})/.exec(t);
  if (m?.[1] === "404") return tx("halaman tidak ditemukan (404); periksa kembali tautannya", "page not found (404); check the link again");
  if (m && ["401", "403"].includes(m[1]!)) return tx("situs menolak dibaca otomatis atau halaman butuh login", "the site refuses automated reading or the page needs a login");
  if (m?.[1] === "429") return tx("situs sedang membatasi akses; coba lagi nanti", "the site is limiting access; try again later");
  if (t.includes("not allowed")) return tx("alamat ini tidak diizinkan (bukan halaman publik)", "this address is not allowed (not a public page)");
  if (t.includes("too little readable text") || t.includes("could not be read")) {
    return tx("halaman memakai JavaScript atau butuh login sehingga isinya tidak terbaca", "the page uses JavaScript or needs a login, so its content could not be read");
  }
  if (t.includes("content type")) return tx("tautan bukan halaman web", "the link is not a web page");
  if (/timed out|timeout/i.test(t)) return tx("situs terlalu lama merespons", "the site took too long to respond");
  return tx("halaman tidak dapat dibuka", "the page could not be opened");
}

/** The marketplace's own id of a listing in its link (Shopee i.<shop>.<item>, Lazada -i<id>, Tokopedia /<store>/<slug>). */
export function listingKey(url: string | null | undefined): string | null {
  const u = safeUrl(url);
  if (!u) return null;
  const m = /i\.(\d+)\.(\d+)/.exec(u.pathname) ?? /^\/product\/(\d+)\/(\d+)/.exec(u.pathname);
  if (m) return `shopee:${m[1]}.${m[2]}`;
  const l = /-i(\d+)(?:-s\d+)?\.html/.exec(u.pathname);
  if (l) return `lazada:${l[1]}`;
  const parts = u.pathname.split("/").filter(Boolean);
  if (u.hostname.endsWith("tokopedia.com") && parts.length >= 2) return `/${parts[0]}/${parts[1]!.replace(/-\d{6,}$/, "")}`;
  return null;
}

/** The store part of a listing id when the link carries it (Shopee i.<shop>.<item>, Tokopedia /<store>/...). */
export function shopKey(url: string | null | undefined): string | null {
  const k = listingKey(url);
  if (k?.startsWith("shopee:")) return `shopee-shop:${k.split(":")[1]!.split(".")[0]}`;
  if (k?.startsWith("/")) return `tokopedia-shop:${k.split("/")[1]!.toLowerCase()}`;
  return null;
}

/** Store handle in a Tokopedia link ('/gundalaphone/...' -> 'gundalaphone'); null elsewhere. */
export function shopNameFromUrl(url: string | null | undefined): string | null {
  const k = shopKey(url);
  return k?.startsWith("tokopedia-shop:") ? k.split(":", 2)[1]! : null;
}

const LIST_PATHS = new Set(["find", "search", "p", "discovery", "promo", "help", "catalog", "c", "s", "mall", "official-store", "list", "inspirasi-shopee", "blog"]);

/** A single product page on a marketplace (not a search/category/store home page). */
export function isProductPage(url: string): boolean {
  const c = classifyLink(url);
  if (c.kind !== "marketplace") return false;
  const path = pathOf(url).split("/").filter(Boolean);
  if (!path.length || LIST_PATHS.has(path[0]!)) {
    return path.length > 0 && (c.platform === "Blibli" || c.platform === "Bukalapak") && path[0] === "p" && path.length >= 3;
  }
  if (c.platform === "Tokopedia") return path.length >= 2;
  if (c.platform === "Shopee") return /-i\.\d+\.\d+$/.test(path.at(-1)!) || (path.length === 3 && path[0] === "product" && /^\d+$/.test(path[1]!) && /^\d+$/.test(path[2]!));
  if (c.platform === "Lazada") return path[0] === "products";
  return path.length >= 2;
}

export function readerSkipped(url: string): boolean {
  const host = hostOf(url);
  return READER_SKIP.some((h) => host === h || host.endsWith(`.${h}`));
}

const NEWS_DOMAINS = [
  "liputan6.com", "detik.com", "kompas.com", "kompas.tv", "tribunnews.com", "cnnindonesia.com", "cnbcindonesia.com", "kumparan.com",
  "okezone.com", "sindonews.com", "tempo.co", "idntimes.com", "jpnn.com", "suara.com", "gizmologi.id", "wikipedia.org", "kontan.co.id",
  "bisnis.com", "merdeka.com", "viva.co.id", "antaranews.com", "inews.id", "grid.id", "beritasatu.com", "republika.co.id", "medcom.id",
  "jalantikus.com", "selular.id", "inet.detik.com", "pricebook.co.id", "youtube.com", "tiktok.com", "reddit.com", "kaskus.co.id", "quora.com",
];
const NEWS_PATH = /\/(read|news|berita|artikel|article|blog|review|reviews|tips|tekno|wiki|video|watch|promosi)(\/|-|$)|daftar-harga|-vs-|perbandingan/i;
const NEWS_TITLE = /\bvs\.?\b|perbandingan|daftar harga|turun harga|harga .{0,40}(turun|naik)|\breview\b|spesifikasi lengkap|cara |tips /i;
const PRODUCT_PATH = /\/(product|products|produk|p|item|shop|toko|jual)\/|[-/]i\.\d+\.\d+|-p-\d+|\.html$/i;
export const DEAD_PAGE = /tujuanmu nggak ada|halaman tidak ditemukan|page not found|produk tidak ditemukan|produk sudah tidak tersedia|barang tidak tersedia/i;

export const hasIdrPrice = (text: string | null | undefined) => /\b(rp|idr)\s?\.?\s?\d/i.test(text ?? "");

/** A shop or marketplace page can carry a purchase offer; a news article, comparison, review, wiki or video cannot. */
export function isShopSource(url: string | null | undefined, title = ""): boolean {
  const u = safeUrl(url);
  if (!u) return false;
  const host = u.hostname.toLowerCase();
  if (NEWS_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) return false;
  return !(NEWS_PATH.test(u.pathname) || NEWS_TITLE.test(title || ""));
}

const FOREIGN_TLD = new Set([
  "uk", "au", "de", "eg", "ca", "us", "sg", "my", "ph", "th", "vn", "in", "nl", "fr", "it", "es", "jp", "kr", "cn", "hk", "tw",
  "nz", "ae", "sa", "za", "ng", "ke", "pk", "br", "mx", "ru", "pl", "se", "ch", "at", "be", "ie", "tr",
]);
const LOCALE_SEG = /^[a-z]{2}([-_][a-z]{2})?$|^[a-z]{2}_smb_[a-z]{2}$/i;

/** A shop outside Indonesia (country domain or a non-Indonesian locale folder such as apple.com/ca/, klarna.com/de/). */
export function foreignSource(url: string | null | undefined): boolean {
  const u = safeUrl(url);
  if (!u) return false;
  if (FOREIGN_TLD.has(u.hostname.toLowerCase().split(".").at(-1)!)) return true;
  const seg = u.pathname.split("/").find(Boolean) ?? "";
  return LOCALE_SEG.test(seg) && !seg.toLowerCase().startsWith("id");
}

/** Order for reading pages: marketplace product pages, then shop product pages, then other shop pages; foreign shops last. */
export function shopPriority(url: string): number {
  if (isProductPage(url)) return 0;
  if (foreignSource(url)) return 3;
  return PRODUCT_PATH.test(pathOf(url)) ? 1 : 2;
}

/** 'Blibli' or 'Shopee' is the platform, not a store: searching "<platform> penipu" says nothing about this seller. */
export const skipSeller = (name: string | null | undefined) =>
  !name || PLATFORM_NAMES.has(name.toLowerCase()) || name.startsWith("Penjual di ") || name.startsWith("Seller on ");

export { domain };
