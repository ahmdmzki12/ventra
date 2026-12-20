import { readFile } from "node:fs/promises";
import {
  analyzeReviews,
  focusText,
  indicator,
  parseCount,
  parseMoney,
  parseRating,
  priceWindow,
  storeAgeMonths,
  textNear,
  textPresent,
  type Decimal,
  type Indicator,
  type ProductAttrs,
} from "@ventra/core";
import { untrusted, type Ctx } from "../../pipeline/ctx.js";
import { tx } from "../../lib/i18n.js";
import { FetchError, NeedInput, ProviderError, type InputField } from "../../pipeline/errors.js";
import { structuredText } from "../../providers/html.js";
import { classifyLink, urlHints, type LinkInfo, type UrlHints } from "../link-source.js";
import { CATS, COND, IND_LABEL, MARKET_HOSTS, PAY, PLATFORMS_SEEN, POSITIVE_BASIS, STORE_CATALOG, fetchReason, listingKey, str } from "./common.js";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type SeenStatus = "verified" | "unverified" | "user_provided";
/** A marketplace number/label as displayed: the parsed value, the text as shown, and where it was read. */
export interface Seen {
  value: number | string;
  text: string;
  status: SeenStatus;
}

export interface Product {
  brand: string | null;
  model: string | null;
  variant: string | null;
  storage: string | null;
  ram: string | null;
  condition: string;
  category: string;
  type: string | null;
  name: string | null;
}

export interface Store {
  rating: Seen | null;
  rating_count: Seen | null;
  sold: Seen | null;
  label: Seen | null;
  joined: Seen | null;
  location: Seen | null;
}
export interface ProductStats {
  rating: Seen | null;
  review_count: Seen | null;
  sold: Seen | null;
}

export interface MarketRef {
  query: string | null;
  count: number;
  examples: { name: string; price: string | null; url: string; platform: string }[];
  low: string | null;
  high: string | null;
  median: string | null;
  evidence_ids: string[];
  _prices: string[];
}

/** Everything read about the listing being checked. */
export interface Listing {
  product: Product;
  search_query: string | null;
  broad_query: string | null;
  platform_seen: string | null;
  price: Decimal | null;
  price_text: string | null;
  seller: string | null;
  seller_claims: string[];
  shipping_cost: Decimal | null;
  warranty_return_claims: string[];
  payment_requested: string;
  urgency_language: string[];
  missing_information: string[];
  readable: boolean;
  product_text: string | null;
  store: Store;
  product_stats: ProductStats;
  reviews_sample: { text: string; stars: string | null }[];
  // filled by stepListing / later steps
  data_source?: "search" | "page" | "screenshot" | "manual";
  source_link: LinkInfo;
  url_evidence_id: string | null;
  listing_urls: string[];
  seller_source: string | null;
  price_unknown: boolean;
  evidence_ids: string[];
  limitations: string[];
  reputation_notes: string[];
  search_terms?: string;
  market_ref?: MarketRef | null;
  comparison?: J;
}

const toNum = (v: Decimal | number | string): number | string => (typeof v === "object" ? v.toNumber() : v);

/**
 * The value is parsed from the text as shown (e.g. '10RB+ terjual'), never taken from the model's own number.
 * verified = that text literally appears in the fetched page; unverified = only read from a screenshot (or a search
 * result). Text the model claims that is not in the page, without a screenshot, is dropped.
 */
export function seen(
  item: unknown,
  parse: (t: string) => Decimal | number | string | null,
  pageText: string | null,
  fromImage: boolean,
  fromSearch = false,
): Seen | null {
  const t = str(item && typeof item === "object" ? (item as J).text_as_seen : item, 80);
  if (!t) return null;
  const v = parse(t);
  if (v === null || v === undefined) return null;
  let status: SeenStatus;
  if (pageText && textPresent(t, pageText)) status = fromSearch ? "unverified" : "verified";
  else if (fromImage) status = "unverified";
  else return null;
  return { value: toNum(v), text: t, status };
}

function manualSeen(v: unknown, parse: (t: string) => Decimal | number | string | null): Seen | null {
  if (v === null || v === undefined || v === "") return null;
  const x = parse(String(v));
  return x === null ? null : { value: toNum(x), text: String(v).slice(0, 80), status: "user_provided" };
}

const URGENCY_CUES =
  /\b(?:hari\s+ini|sekarang|segera|buruan|cepat(?:an)?|terakhir|berakhir|habis|sisa\s+\d+|tinggal\s+\d+|\d+\s*(?:jam|menit)|limited|hanya\s+(?:hari|untuk|sampai)|sampai\s+(?:jam|besok|nanti)|dp|transfer|langsung\s+bayar|bayar\s+(?:dulu|sekarang|langsung)|keburu|jangan\s+sampai|kesempatan|now|today|hurry|last\s+chance)\b/i;

/** Only words that push the buyer to pay now count; selling words ('TERLARIS!!!', 'BEST SELLER', 'READY STOCK') do not. */
export const isUrgency = (x: unknown) => URGENCY_CUES.test(String(x ?? ""));

const textParse = (v: string) => str(v, 80);
const strList = (x: unknown, n: number, max: number) => (Array.isArray(x) ? x.map((v) => String(v).slice(0, n)).slice(0, max) : []);

export function normalizeListing(
  raw: J | null | undefined,
  manual: J | null = null,
  pageText: string | null = null,
  fromImage = false,
  labelText: string | null = null,
  fromSearch = false,
): Listing {
  const r: J = raw ?? {};
  const man: J = manual ?? {};
  const st: J = r.store && typeof r.store === "object" ? r.store : {};
  const ps: J = r.product_stats && typeof r.product_stats === "object" ? r.product_stats : {};
  const sn = (item: unknown, parse: (t: string) => Decimal | number | string | null) => seen(item, parse, pageText, fromImage, fromSearch);
  const store: Store = {
    rating: sn(st.rating, parseRating),
    rating_count: sn(st.rating_count, parseCount),
    sold: sn(st.sold, parseCount),
    label: sn(st.label, textParse),
    joined: sn(st.joined, textParse),
    location: sn(st.location, textParse),
  };
  const pstats: ProductStats = { rating: sn(ps.rating, parseRating), review_count: sn(ps.review_count, parseCount), sold: sn(ps.sold, parseCount) };
  const ms = manualSeen(man.store_rating, parseRating);
  if (ms) store.rating = ms;
  const mr = manualSeen(man.review_count, parseCount);
  if (mr) pstats.review_count = mr;
  const msold = manualSeen(man.sold, parseCount);
  if (msold) pstats.sold = msold;
  const ml = manualSeen(man.store_label, textParse);
  if (ml) store.label = ml;
  const reviews: Listing["reviews_sample"] = [];
  for (const rv of (Array.isArray(r.reviews_sample) ? r.reviews_sample : []).slice(0, 10)) {
    const t = rv && typeof rv === "object" ? str(rv.text, 300) : null;
    if (!t) continue;
    if (pageText && !textPresent(t.slice(0, 60), pageText) && !fromImage) continue; // a review the model 'saw' that is not in the page is dropped
    reviews.push({ text: t, stars: str(rv.stars, 4) });
  }
  const p: J = r.product && typeof r.product === "object" ? r.product : {};
  const sel: J = r.seller && typeof r.seller === "object" ? r.seller : {};
  const pr: J = r.price && typeof r.price === "object" ? r.price : {};
  const cond = str(p.condition) ?? "unknown";
  const cat = str(p.category) ?? "generic";
  const seenPlatform = (str(r.platform_seen, 40) ?? "").toLowerCase();
  const L: Listing = {
    product: {
      brand: str(p.brand),
      model: str(p.model),
      variant: str(p.variant),
      storage: str(p.storage),
      ram: str(p.ram),
      condition: COND.has(cond) ? cond : "unknown",
      category: CATS.has(cat) ? cat : "generic",
      type: str(p.type, 60),
      name: str(p.name, 160),
    },
    search_query: str(r.search_query, 100),
    broad_query: str(r.broad_query, 80),
    platform_seen: PLATFORMS_SEEN.find((x) => x.toLowerCase() === seenPlatform) ?? null,
    price: parseMoney(pr.amount),
    price_text: str(pr.text_as_seen, 80),
    seller: str(sel.display_name),
    seller_claims: strList(sel.claims, 120, 5),
    shipping_cost: parseMoney(r.shipping_cost),
    warranty_return_claims: strList(r.warranty_return_claims, 120, 5),
    payment_requested: PAY.has(r.payment_requested) ? r.payment_requested : "unknown",
    urgency_language: (Array.isArray(r.urgency_language) ? r.urgency_language : []).filter(isUrgency).map((x: unknown) => String(x).slice(0, 120)).slice(0, 5),
    missing_information: strList(r.missing_information, 120, 10),
    readable: r.readable !== false,
    product_text: null,
    store,
    product_stats: pstats,
    reviews_sample: reviews,
    source_link: { kind: null, platform: null, normalized_url: null, message: null },
    url_evidence_id: null,
    listing_urls: [],
    seller_source: null,
    price_unknown: false,
    evidence_ids: [],
    limitations: [],
    reputation_notes: [],
  };
  if (L.price !== null && pageText && !fromImage && !priceWindow(L.price, pageText)) {
    L.price = null; // a price the model 'read' that is not written in the page/search text is not used (anti-hallucination)
  }
  if (man.product) L.product_text = str(man.product, 200);
  if (man.price !== undefined && man.price !== null && parseMoney(man.price) !== null) L.price = parseMoney(man.price);
  if (man.seller) L.seller = str(man.seller);
  const lab = store.label;
  if (lab && lab.status === "verified" && !(L.seller && textNear(lab.text, L.seller, labelText ?? pageText))) {
    // badge words ('Mall', 'Official Store') also appear in site menus: only the badge beside the store name counts
    store.label = fromImage || fromSearch ? { ...lab, status: "unverified" } : null;
  }
  return L;
}

export const attrs = (p: Product): ProductAttrs => ({
  brand: p.brand,
  model: p.model,
  storage: p.storage ?? p.variant,
  ram: p.ram,
  condition: p.condition,
  type: p.type,
});

/** Short human name: the title as shown, else type + brand + model. */
export function productLabel(p: Partial<Product> | { name?: string | null }, fallback = "produk ini"): string {
  const q = p as Partial<Product>;
  if (q.name) return q.name;
  return [q.type, q.brand, q.model, q.storage ?? q.variant].filter(Boolean).join(" ") || fallback;
}

const normWords = (t: string | null | undefined) => (t ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const TITLE_NOISE = new Set([
  "best", "quality", "terlaris", "termurah", "murah", "promo", "ori", "original", "oryginal", "100", "bisa", "cod", "ready", "stock",
  "stok", "seller", "shopee", "tokopedia", "lazada", "gratis", "ongkir", "free", "termurah!!!", "new", "hot", "sale", "diskon", "garansi", "toko",
]);
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * When a marketplace page cannot be read (Shopee blocks automatic readers), learn about THIS listing from what search
 * engines already indexed: results with the same listing id, or whose text quotes the listing title.
 * Nothing is bypassed: only public search results are used, and every value from them stays 'unverified'.
 */
export async function listingFromSearch(ctx: Ctx, url: string, hints: UrlHints, src: LinkInfo): Promise<{ text: string; ids: string[]; same: string | null } | null> {
  const title = hints.product;
  if (!title) return null;
  const host = MARKET_HOSTS[src.platform ?? ""];
  const words = title.split(/\s+/).filter(Boolean);
  // sellers stuff titles with marketing words: they make searches miss the listing
  const coreW = title.replace(/[^\p{L}\p{N}_\s.-]/gu, " ").split(/\s+/).filter((w) => w && !TITLE_NOISE.has(w.toLowerCase())).slice(0, 9);
  const core = coreW.length ? coreW : words.slice(0, 9);
  const queries: [string, J][] = [[words.slice(0, 12).join(" "), host ? { includeDomains: [host] } : {}]];
  if (host) {
    // the deeper search finds listings (and list pages quoting their title and price) the basic index misses
    queries.push([core.slice(0, 6).join(" "), { includeDomains: [host], depth: "advanced" }], [`${core.slice(0, 7).join(" ")} ${src.platform}`, { country: "indonesia" }]);
  }
  const { flat: evs } = await ctx.searchMany(queries, 6);
  const key = listingKey(url);
  const needle = words.length >= 4 ? normWords(words.slice(0, 7).join(" ")) : null; // a 2-word title would match unrelated listings
  const keep: [(typeof evs)[number], string][] = [];
  let same: string | null = null;
  const seenIds = new Set<string>();
  for (const e of evs) {
    if (seenIds.has(e.evidence_id)) continue;
    seenIds.add(e.evidence_id);
    const blob = `${e.title || ""} ${ctx.fulltext.get(e.evidence_id) ?? e.excerpt}`;
    const isSame = !!key && listingKey(e.source_url) === key;
    if (isSame || (needle && normWords(blob).includes(needle))) {
      keep.push([e, blob]);
      if (isSame && !same) same = e.evidence_id;
    }
  }
  if (!keep.length) return null;
  const head = normWords(words.slice(0, 7).join(" ")).split(" ").filter(Boolean).slice(0, 4);
  const near = head.length >= 3 ? new RegExp(head.map(escRe).join("[^a-z0-9]+"), "i") : null;
  // a marketplace list page quotes many listings: keep the part that starts at THIS listing's title
  const around = (blob: string) => {
    const m = near ? near.exec(blob) : null;
    return m ? blob.slice(Math.max(0, m.index - 100), m.index + 800) : blob.slice(0, 900);
  };
  const text = keep
    .slice(0, 6)
    .map(([e, blob]) => `[Hasil pencarian ${key && listingKey(e.source_url) === key ? "(listing yang sama)" : "(menyebut judul listing ini)"}] ${around(blob)}`)
    .join("\n");
  return { text, ids: keep.slice(0, 6).map(([e]) => e.evidence_id), same };
}

function publicLinkKey(raw: string): string | null {
  const normalized = classifyLink(raw).normalized_url;
  try {
    const u = new URL(normalized ?? raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    const query = new URLSearchParams([...u.searchParams].sort(([a], [b]) => a.localeCompare(b))).toString();
    return `${host}${path}${query ? `?${query}` : ""}`;
  } catch {
    return null;
  }
}

/** Search exact public links when a social or short link has no product title to search by. */
export async function listingFromExactLinkSearch(ctx: Ctx, url: string): Promise<{ text: string; ids: string[]; same: string | null } | null> {
  const key = publicLinkKey(url);
  if (!key) return null;
  const { flat } = await ctx.searchMany([[`"${classifyLink(url).normalized_url ?? url}"`, { country: "indonesia" }]], 5);
  const matches = flat.filter((e) => publicLinkKey(e.source_url ?? "") === key);
  if (!matches.length) return null;
  return {
    text: matches
      .slice(0, 5)
      .map((e) => `[Hasil pencarian yang cocok dengan tautan] ${ctx.fulltext.get(e.evidence_id) ?? `${e.title}. ${e.excerpt}`}`)
      .join("\n"),
    ids: matches.slice(0, 5).map((e) => e.evidence_id),
    same: matches[0]!.evidence_id,
  };
}

const STAT = '{"text_as_seen":string|null}';
const LISTING_PROMPT =
  "Task: read a shopping listing (screenshot images and/or page text). Return JSON: " +
  '{"product":{"name","type","brand","model","variant","storage","ram","condition":"new|used|refurbished|unknown","category":"phone|laptop|generic"},' +
  '"search_query":string,"broad_query":string|null,"platform_seen":string|null,' +
  '"price":{"amount":number|null,"text_as_seen":string|null},"seller":{"display_name":string|null,"claims":[string]},' +
  '"shipping_cost":number|null,"warranty_return_claims":[string],' +
  '"payment_requested":"unknown|marketplace_checkout|bank_transfer|cod|ewallet|other","urgency_language":[string],' +
  `"store":{"rating":${STAT},"rating_count":${STAT},"sold":${STAT},"label":${STAT},"joined":${STAT},"location":${STAT}},` +
  `"product_stats":{"rating":${STAT},"review_count":${STAT},"sold":${STAT}},` +
  '"reviews_sample":[{"text":string,"stars":string|null}],' +
  '"missing_information":[string],"readable":boolean}. Amounts are plain numbers in IDR. Set readable=false if you cannot read the listing. ' +
  "store = the SELLER'S STORE (store rating, number of store ratings, store sales/transactions, the platform badge such as " +
  "Mall, Official Store, Star, Star+, Power Merchant, LazMall, the 'joined/bergabung' text, city). product_stats = THIS product only. " +
  'For every text_as_seen copy the characters exactly as displayed (e.g. "4.9", "1,2rb penilaian", "10RB+ terjual", ' +
  '"Bergabung 3 tahun lalu"); null when it is not visible. Never compute, round or guess these values. ' +
  "reviews_sample: at most 10 buyer reviews that are visible, copied verbatim; [] if none. " +
  "How marketplaces show these numbers: Tokopedia store block '<Store> Follow 4.9(9 rb) 190 total barang' = store rating \"4.9\", " +
  "store rating_count \"9 rb\"; product line 'Terjual 3 • bintang 5(2 rating)' = product sold \"Terjual 3\", product rating \"5\", " +
  "review_count \"2 rating\"; badges 'Mall'/'Official Store'/'Power Merchant' appear next to the store name. " +
  "Shopee: '4.8 | 1,2RB Penilaian | 10RB+ Terjual' for the product; store box shows 'Penilaian 12,3RB', 'Bergabung 5 tahun lalu', " +
  "badges 'Star', 'Star+', 'Mall'. Lazada: 'LazMall', 'Penilaian Positif Seller 95%'. Ignore site menus and banners. " +
  "urgency_language = only words that push the buyer to PAY NOW or lose the deal (e.g. 'transfer hari ini juga', " +
  "'promo berakhir 1 jam lagi, langsung bayar', 'stok terakhir, DP sekarang'); ordinary selling words such as " +
  "'terlaris', 'best seller', 'ready stock', 'promo', 'diskon', 'ori 100%' are NOT urgency language; [] when none. " +
  "product.name = the product title as shown. product.type = the KIND of item as a short common Indonesian noun " +
  '(e.g. "sandal", "sepatu lari", "HP", "laptop", "kaos", "tas ransel"); always fill it when you can tell what the item is. ' +
  'brand = only a real brand name shown on the listing (not a size, color or seller name). Sizes such as "UK 30" or "42" go in variant. ' +
  "search_query = what an Indonesian shopper would type on Tokopedia/Shopee to find this exact product: kind of item + brand + model " +
  '(+ key variant), 2-6 words, e.g. "sandal Hero RDM", "iPhone 13 128GB". ' +
  "broad_query = 2-5 Indonesian words for the same KIND of item without brand, model, size or seller words, used to learn the " +
  'usual market price (e.g. "sandal jepit anak laki-laki", "HP Android 128GB", "kaos polos pria"). ' +
  "platform_seen = the marketplace whose page this is when its name/domain is visible (address bar, logo, 'Jaminan Shopee'), " +
  "one of Tokopedia, Shopee, Lazada, Blibli, Bukalapak, TikTok Shop; null when not visible.";

export async function stepListing(ctx: Ctx): Promise<Listing> {
  const inp: J = ctx.m.input;
  const manual: J | null = inp.manual ?? null;
  const images: { mime: string; data: Buffer }[] = [];
  const texts: string[] = [];
  const lim: string[] = [];
  const bodyTexts: string[] = [];
  let fromSearch = false;
  let priceUnknown = false;
  let listingUrls: string[] = [];
  const evIds: string[] = [];
  for (const uid of (inp.upload_ids as string[]) ?? []) {
    const u = await ctx.repo.getUpload(ctx.owner, uid);
    let data: Buffer;
    try {
      if (!u) throw new Error("gone");
      data = await readFile(u.path);
    } catch {
      throw new FetchError("an uploaded screenshot is no longer available");
    }
    images.push({ mime: u.mime, data });
    const ev = await ctx.addEvidence({
      uploadId: uid,
      sourceType: "user_screenshot",
      tier: "C_user_generated",
      title: tx("Screenshot dari pengguna", "Screenshot from the user"),
      limitations: [tx("teks dibaca model; belum diverifikasi", "text read by the model; not verified")],
    });
    evIds.push(ev.evidence_id);
  }
  const url: string | null = inp.url ?? null;
  const src: LinkInfo = url ? classifyLink(url) : { kind: null, platform: null, normalized_url: null, message: null };
  const hints: UrlHints = url ? urlHints(url) : { platform: null, store: null, product: null };
  let urlEv: string | null = null;
  if (url) {
    try {
      const page = await ctx.readPage(url, src.kind === "marketplace");
      const note = [tx("halaman publik; belum diverifikasi", "public page; not verified")];
      if (page.via === "reader") note.push(tx("dibaca melalui layanan pembaca halaman karena situs tidak bisa dibaca langsung", "read through a page-reader service because the site could not be read directly"));
      else if (page.via === "direct+reader") note.push(tx("sebagian isi dibaca melalui layanan pembaca halaman", "part of the content was read through a page-reader service"));
      const ev = await ctx.addEvidence({
        sourceUrl: url,
        sourceType: "user_url",
        tier: "D_unverified",
        title: page.title || productLabel({ name: hints.product }, src.platform ?? ""),
        excerpt: page.text.slice(0, 300),
        limitations: note,
      });
      ctx.fulltext.set(ev.evidence_id, page.text);
      evIds.push(ev.evidence_id);
      urlEv = ev.evidence_id;
      texts.push(focusText(page.text, 8000));
      // a marketplace's meta description ('... di Toko X Mall') is SEO text, not the badge on the page
      const stPrefix = Object.keys(page.structured).length ? structuredText(page.structured) : "";
      bodyTexts.push(stPrefix && page.text.startsWith(stPrefix) ? page.text.slice(stPrefix.length) : page.text);
    } catch (e) {
      if (!(e instanceof FetchError)) throw e;
      const canSearch = src.kind !== "unsupported" && !images.length && !manual;
      const found = canSearch
        ? src.kind === "marketplace" && hints.product
          ? await listingFromSearch(ctx, url, hints, src)
          : await listingFromExactLinkSearch(ctx, url)
        : null;
      if (found) {
        fromSearch = true;
        texts.push([hints.product ? `Judul listing dari tautan: ${hints.product}` : "", found.text].filter(Boolean).join("\n"));
        evIds.push(...found.ids);
        urlEv = found.same;
        listingUrls = found.ids
          .map((i) => ctx.evidence.get(i)?.source_url)
          .filter((u): u is string => !!u && listingKey(u) === listingKey(url));
        lim.push(
          tx(
            `Halaman ${src.platform} tidak bisa dibaca langsung (${fetchReason(e)}), jadi data listing diambil dari hasil mesin pencari ` +
              "tentang listing ini. Harga dan angka toko bisa sudah berubah; cek lagi di aplikasi sebelum membayar.",
            `The ${src.platform} page could not be read directly (${fetchReason(e)}), so the listing data comes from search engine results ` +
              "about this listing. Prices and store figures may have changed; check again in the app before paying.",
          ),
        );
      } else if (canSearch && hints.product) {
        // nothing indexed about this listing: still check the product and other stores from the title in the link
        fromSearch = true;
        texts.push(`Judul listing dari tautan: ${hints.product}`);
        priceUnknown = true;
        const ev = await ctx.addEvidence({
          sourceUrl: url,
          sourceType: "user_url",
          tier: "D_unverified",
          title: productLabel({ name: hints.product }),
          excerpt: tx(`Judul di tautan: ${hints.product}`, `Title in the link: ${hints.product}`),
          limitations: [tx("halaman tidak dapat dibaca; hanya judul di tautan yang dipakai", "page could not be read; only the title in the link was used")],
        });
        evIds.push(ev.evidence_id);
        lim.push(
          tx(
            `Halaman ${src.platform} tidak bisa dibaca langsung (${fetchReason(e)}) dan listing ini belum ditemukan di mesin pencari, ` +
              "jadi harga dan data tokonya belum diketahui. Produk dikenali dari judul di tautan.",
            `The ${src.platform} page could not be read directly (${fetchReason(e)}) and this listing was not found in search engines, ` +
              "so its price and store data are not known yet. The product was identified from the title in the link.",
          ),
        );
      } else {
        lim.push(tx(`Tautan tidak dapat dibaca otomatis (${fetchReason(e)}).`, `The link could not be read automatically (${fetchReason(e)}).`));
      }
      if (!found && !fromSearch && !images.length && !manual) {
        const fields: InputField[] = [
          { name: "product", label: tx("Nama produk (merek, model, varian)", "Product name (brand, model, variant)"), value: hints.product },
          { name: "price", label: tx("Harga (Rp)", "Price (Rp)") },
          { name: "seller", label: tx("Nama penjual/toko", "Seller/store name"), value: hints.store },
        ];
        let msg: string;
        if (src.kind === "marketplace") {
          fields.push(
            { name: "store_rating", label: tx("Rating toko (mis. 4,9)", "Store rating (e.g. 4.9)") },
            { name: "sold", label: tx("Jumlah terjual (mis. 1RB+)", "Units sold (e.g. 1K+)") },
            { name: "store_label", label: tx("Label toko (mis. Mall, Official Store, Star+)", "Store label (e.g. Mall, Official Store, Star+)") },
          );
          msg = tx(
            `Halaman ${src.platform} tidak bisa dibaca otomatis. Unggah screenshot halaman produk yang memperlihatkan harga, ` +
              "rating toko, jumlah terjual, dan label toko, atau isi data berikut secara manual.",
            `The ${src.platform} page could not be read automatically. Upload a screenshot of the product page showing the price, ` +
              "store rating, units sold and store label, or fill in the details below manually.",
          );
        } else if (src.kind === "social") {
          msg = tx(
            `Tautan ${src.platform} tidak menampilkan detail produk yang bisa dibaca dan hasil pencarian publik yang cocok tidak ditemukan. ` +
              "Agar tidak menebak nama produk atau harga, unggah screenshot iklan/percakapan atau isi data produk secara manual.",
            `This ${src.platform} link does not expose readable product details, and no matching public search result was found. ` +
              "To avoid guessing the product name or price, upload a screenshot of the ad/chat or enter the product details manually.",
          );
        } else {
          msg = tx(
            "Tautan tidak bisa dibaca otomatis. Unggah screenshot iklan atau isi data produk secara manual.",
            "The link could not be read automatically. Upload a screenshot of the ad or fill in the product details manually.",
          );
        }
        throw new NeedInput(msg, fields);
      }
    }
  }
  let raw: J = {};
  if (images.length || texts.length) {
    const args = [ "listing", LISTING_PROMPT, untrusted(texts.join("\n\n") || "(see attached screenshot images)"), images.length ? images : undefined ] as const;
    if (fromSearch) {
      // read from search results / the link title: if the AI service fails, go on with the title in the link
      try {
        raw = await ctx.llmJson(...args);
      } catch (e) {
        if (!(e instanceof ProviderError)) throw e;
        lim.push(tx("Layanan AI sedang gangguan saat membaca listing; produk dikenali dari judul di tautan saja.", "The AI service had a problem reading the listing; the product was identified from the title in the link only."));
      }
    } else {
      raw = await ctx.llmJson(...args);
    }
  }
  const L = normalizeListing(raw, manual, texts.join("\n"), images.length > 0, bodyTexts.length ? bodyTexts.join("\n") : null, fromSearch);
  L.data_source = fromSearch ? "search" : bodyTexts.length ? "page" : images.length ? "screenshot" : "manual";
  if (fromSearch && !L.platform_seen) L.platform_seen = src.platform;
  L.source_link = src;
  L.url_evidence_id = urlEv;
  L.listing_urls = listingUrls;
  if (src.kind === "social") {
    lim.push(
      tx(
        `Sumber berasal dari ${src.platform}: rating toko, jumlah terjual, dan label toko tidak tersedia, ` +
          "sehingga reputasi penjual tidak dapat diverifikasi dari platform.",
        `The source is ${src.platform}: store rating, units sold and store label are not available, ` +
          "so the seller's reputation cannot be verified from the platform.",
      ),
    );
  }
  let p = L.product;
  if (L.product_text && !(p.brand || p.model)) {
    const parsed = await ctx.llmJson(
      "parse_product",
      'Split a product description into attributes. Return {"name","type","brand","model","variant","storage","ram","condition":"new|used|refurbished|unknown","category":"phone|laptop|generic","search_query"}. ' +
        "type = kind of item as a short Indonesian noun (e.g. sandal, HP, laptop); search_query = 2-6 words a shopper would type on Tokopedia/Shopee.",
      untrusted(L.product_text),
    );
    const nq = normalizeListing({ product: parsed, search_query: parsed.search_query });
    const keepOwn = Object.fromEntries(Object.entries(p).filter(([k, v]) => v && k !== "condition" && k !== "category"));
    L.product = { ...nq.product, ...keepOwn } as Product;
    L.search_query = L.search_query ?? nq.search_query;
    if (!(L.product.brand || L.product.model)) L.product.model = L.product_text;
    L.product.name = L.product.name ?? L.product_text;
  }
  p = L.product;
  L.seller_source = null;
  if (L.seller) {
    L.seller_source =
      bodyTexts.length && textPresent(L.seller, bodyTexts.join("\n"))
        ? "page"
        : manual?.seller
          ? "manual"
          : images.length
            ? "screenshot"
            : fromSearch
              ? "search"
              : "listing";
  } else if (hints.store) {
    L.seller = hints.store; // store handle in the marketplace link
    L.seller_source = "link";
  }
  if (fromSearch && L.price === null && (p.brand || p.model || p.name || hints.product)) {
    // a marketplace link we could only identify by its title: go on without a price rather than asking the user
    priceUnknown = true;
    p.name = p.name ?? hints.product;
    L.readable = true;
    lim.push(tx("Harga listing ini tidak terbaca otomatis; cek harga final di aplikasi sebelum membayar.", "This listing's price could not be read automatically; check the final price in the app before paying."));
  }
  L.price_unknown = priceUnknown;
  if (!(p.brand || p.model || p.name) || (L.price === null && !priceUnknown) || (!L.readable && !manual)) {
    throw new NeedInput(tx("Informasi penting belum terbaca jelas. Lengkapi data berikut agar pencarian akurat.", "Some key details could not be read clearly. Fill in the details below so the search is accurate."), [
      { name: "product", label: tx("Nama produk (merek, model, varian)", "Product name (brand, model, variant)"), value: p.name ?? hints.product },
      { name: "price", label: tx("Harga (Rp)", "Price (Rp)") },
      { name: "seller", label: tx("Nama penjual/toko (jika ada)", "Seller/store name (if any)"), value: L.seller },
    ]);
  }
  L.evidence_ids = evIds;
  L.limitations = lim;
  return L;
}

export function field(L: Listing, key: string): Seen | null {
  const [part, name] = key.split(".") as [string, string];
  return part === "s" ? (L.store as unknown as Record<string, Seen | null>)[name] ?? null : (L.product_stats as unknown as Record<string, Seen | null>)[name] ?? null;
}

/**
 * Store reputation and review patterns -> indicators (code decides; the model only copied what was displayed).
 * Warning signs count even when read from a screenshot or typed by the user (caution is the safe side);
 * reassuring signs count only when their numbers were verified on the fetched page.
 */
export function stepReputation(L: Listing): { inds: Indicator[]; expl: Record<string, string>; notes: string[] } {
  const v = (key: string) => field(L, key)?.value ?? null;
  const joined = field(L, "s.joined");
  const found = analyzeReviews({
    rating: v("p.rating") as number | null,
    reviewCount: v("p.review_count") as number | null,
    sold: v("p.sold") as number | null,
    reviews: L.reviews_sample,
    label: v("s.label") as string | null,
    storeRating: v("s.rating") as number | null,
    storeRatingCount: v("s.rating_count") as number | null,
    storeAge: joined ? storeAgeMonths(joined.text) : null,
    storeSold: v("s.sold") as number | null,
  });
  const inds: Indicator[] = [];
  const expl: Record<string, string> = {};
  const notes: string[] = [];
  for (const f of found) {
    if (!(f.code in STORE_CATALOG)) continue;
    if (f.polarity === "positive") {
      const basis = (POSITIVE_BASIS[f.code] ?? []).map((k) => field(L, k));
      if (!basis.length || basis.some((b) => b?.status !== "verified") || !L.url_evidence_id) {
        notes.push(tx(`${IND_LABEL[f.code]}: terlihat, tetapi belum dapat diverifikasi dari halaman sumber sehingga tidak dihitung.`, `${IND_LABEL[f.code]}: seen, but could not be verified from the source page, so it is not counted.`));
        continue;
      }
      inds.push(indicator(f.code, "positive", "low", [L.url_evidence_id], 1));
    } else {
      inds.push(indicator(f.code, "negative", "low", [...L.evidence_ids], 1));
    }
    expl[f.code] = f.detail;
  }
  if (L.source_link.kind !== "social" && !Object.values(L.store).some(Boolean) && !Object.values(L.product_stats).some(Boolean)) {
    notes.push(tx("Rating toko, jumlah ulasan, jumlah terjual, dan label toko tidak ditemukan di sumber yang dibaca.", "Store rating, review count, units sold and store label were not found in the sources read."));
  }
  return { inds, expl, notes };
}

export type Rep = { inds: Indicator[]; expl: Record<string, string> };

/** Read the listing and its store data. */
export async function phaseListing(ctx: Ctx): Promise<{ L: Listing; rep: Rep }> {
  const L = await ctx.task("listing", "Membaca iklan dan mengenali produk", () => stepListing(ctx));
  const rep = await ctx.task("reputation", "Menilai reputasi toko dan pola ulasan", async () => {
    const r = stepReputation(L);
    L.reputation_notes = r.notes;
    return { inds: r.inds, expl: r.expl };
  });
  return { L, rep };
}

export function searchTerms(L: Listing): string {
  const p = L.product;
  const q = L.search_query || [p.type, p.brand, p.model, p.storage ?? p.variant].filter(Boolean).join(" ");
  return (q || productLabel(p, "")).replace(/\s+/g, " ").trim().slice(0, 100);
}
