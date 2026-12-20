import {
  Decimal,
  focusText,
  idrPriceWindow,
  matchProduct,
  medianDec,
  parseCount,
  parseMoney,
  parseRating,
  reputationScore,
  textNear,
  textPresent,
  type MatchResult,
} from "@ventra/core";
import { bi, tx } from "../../lib/i18n.js";
import { untrusted, type Ctx, type Evidence } from "../../pipeline/ctx.js";
import { BudgetExceeded, ProviderError } from "../../pipeline/errors.js";
import type { FetchedPage } from "../../providers/fetcher.js";
import { classifyLink } from "../link-source.js";
import {
  CLASS_ORDER,
  DEAD_PAGE,
  MARKET_DOMAINS,
  PLATFORM_NAMES,
  domain,
  fmt,
  foreignSource,
  hasIdrPrice,
  isProductPage,
  isShopSource,
  listingKey,
  pathOf,
  readerSkipped,
  shopKey,
  shopNameFromUrl,
  shopPriority,
  sortIds,
  str,
} from "./common.js";
import { attrs, normalizeListing, productLabel, searchTerms, seen, type Listing, type MarketRef } from "./listing.js";

/** Why a search result was not used as an offer; counted and shown in the report. */
const WHY = bi(
  {
    article: "sumbernya artikel/berita, bukan toko",
    dead: "halaman produknya sudah tidak ada",
    listingPage: "halaman daftar/pencarian marketplace, bukan halaman satu toko",
    noRupiah: "harga tidak tertulis dalam rupiah di sumber",
    different: "produknya berbeda",
    farPrice: "harga terlalu jauh dari harga pasar (kemungkinan produk lain)",
  },
  {
    article: "the source is an article/news, not a store",
    dead: "the product page no longer exists",
    listingPage: "a marketplace list/search page, not a single store's page",
    noRupiah: "the price is not written in rupiah in the source",
    different: "a different product",
    farPrice: "price too far from the market price (probably another product)",
  },
);

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface OfferRep {
  score: number | null;
  signals: string[];
  rating: number | null;
  rating_count: number | null;
  sold: number | null;
  label: string | null;
  warranty_verified: boolean;
}

export interface Candidate {
  offer_id: string;
  merchant: string;
  url: string;
  evidence_id: string;
  price: Decimal;
  shipping: Decimal | null;
  availability: "known_available" | "known_unavailable" | "unknown";
  match: MatchResult;
  claims: string[];
  name: string | null;
  platform: string | null;
  payment_text: string | null;
  rep: OfferRep;
}

export type Rejected = Record<string, number>;

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** Reputation of an alternative from rating/count/sold/label written in ITS OWN evidence text only (anti-hallucination). */
export function offerReputation(o: J, text: string, merchant: string | null = null): OfferRep {
  const sn = {
    store_rating_text: seen(o.store_rating_text, parseRating, text, false),
    rating_count_text: seen(o.rating_count_text, parseCount, text, false),
    sold_text: seen(o.sold_text, parseCount, text, false),
    store_label_text: seen(o.store_label_text, (t) => str(t, 80), text, false),
  };
  const lab = sn.store_label_text;
  if (lab && !(merchant && (textNear(lab.text, merchant, text) || merchant.toLowerCase().includes(lab.text.toLowerCase())))) sn.store_label_text = null;
  const val = (k: keyof typeof sn) => sn[k]?.value ?? null;
  const score = reputationScore({
    rating: val("store_rating_text") as number | null,
    ratingCount: val("rating_count_text") as number | null,
    sold: val("sold_text") as number | null,
    label: val("store_label_text") as string | null,
  });
  const claims = (Array.isArray(o.warranty_return_claims) ? o.warranty_return_claims : []).filter((x: unknown) => textPresent(String(x).slice(0, 60), text));
  return {
    score: score === null ? null : round3(score),
    signals: Object.values(sn).filter((x) => x).map((x) => x!.text),
    rating: val("store_rating_text") as number | null,
    rating_count: val("rating_count_text") as number | null,
    sold: val("sold_text") as number | null,
    label: val("store_label_text") as string | null,
    warranty_verified: claims.length > 0,
  };
}

/** Product pages through the page-reading service in one request (optional: snippets are still used without it). */
async function readMany(ctx: Ctx, urls: string[]): Promise<Map<string, FetchedPage | Error>> {
  const reader = ctx.prov.reader;
  const list = urls.filter((u) => !readerSkipped(u));
  if (!list.length || !reader) return new Map();
  const todo: string[] = [];
  for (const u of list) {
    try {
      ctx.spend("fetch");
      todo.push(u);
    } catch (e) {
      if (e instanceof BudgetExceeded) break;
      throw e;
    }
  }
  try {
    return todo.length ? await reader.readMany(todo) : new Map();
  } catch {
    return new Map();
  }
}

/**
 * Usual price of the same KIND of item (any brand) from search snippets, as rupiah written in each snippet.
 * Only a reference for "is this price unusual?"; never shown as an offer. null when fewer than 3 prices are found.
 */
export async function marketReference(ctx: Ctx, L: Listing, evsIn: Evidence[]): Promise<MarketRef | null> {
  const evs = evsIn.filter((e) => isShopSource(e.source_url, e.title || "") && !foreignSource(e.source_url)).slice(0, 10);
  if (!evs.length) return null;
  let raw: J;
  try {
    raw = await ctx.llmJson(
      "market_prices",
      "Task: list the prices of products of the SAME KIND as the reference (any brand), as written in the evidence items. " +
        'Return {"items":[{"evidence_id","name","price":number,"price_text":string}]}. price_text = the price exactly as written (e.g. "Rp35.000"). ' +
        "Only new items of the same kind; skip accessories, bundles/grosir packs, used items, and prices not written in rupiah. At most 12 items.",
      untrusted(`Reference kind of item: ${L.broad_query} (product: ${productLabel(L.product)})\nEvidence items:\n${ctx.evidenceBrief(evs, 900)}`),
    );
  } catch (e) {
    if (e instanceof ProviderError) return null;
    throw e;
  }
  let prices: Decimal[] = [];
  const ids: string[] = [];
  const seenKeys = new Set<string>();
  const items: { name: string; price: Decimal; url: string; platform: string }[] = [];
  for (const it of (Array.isArray(raw.items) ? raw.items : []).slice(0, 12)) {
    const ev = ctx.evidence.get(String(it?.evidence_id));
    const price = parseMoney(it?.price);
    if (!ev || price === null || price.lte(0)) continue;
    if (!idrPriceWindow(price, `${ctx.fulltext.get(ev.evidence_id) ?? ev.excerpt} ${ev.title || ""}`)) continue;
    const k = `${ev.evidence_id}|${price.toString()}`;
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    prices.push(price);
    ids.push(ev.evidence_id);
    items.push({
      name: str(it.name, 90) || ev.title || domain(ev.source_url),
      price,
      url: ev.source_url!,
      platform: classifyLink(ev.source_url).platform || domain(ev.source_url),
    });
  }
  if (prices.length < 3) return null;
  prices.sort((a, b) => a.comparedTo(b));
  if (prices.length >= 6) prices = prices.slice(1, -1); // drop the extremes of a longer list
  const mid = medianDec(prices);
  const examples = [...items]
    .sort((a, b) => a.price.minus(mid).abs().comparedTo(b.price.minus(mid).abs()))
    .slice(0, 3)
    .sort((a, b) => a.price.comparedTo(b.price))
    .map((x) => ({ ...x, price: fmt(x.price) }));
  return {
    query: L.broad_query,
    count: prices.length,
    examples,
    low: fmt(prices[0]),
    high: fmt(prices.at(-1)),
    median: fmt(mid),
    evidence_ids: sortIds(ids),
    _prices: prices.map((x) => x.toString()),
  };
}

/** Other stores selling the same product. query: other search words chosen by the AI agent (default: from the listing). */
export async function stepAlternatives(ctx: Ctx, L: Listing, query: string | null = null): Promise<{ cands: Candidate[]; rejected: Rejected }> {
  const p = L.product;
  const base = String(query ?? "").replace(/\s+/g, " ").trim().slice(0, 100) || searchTerms(L);
  L.search_terms = base;
  await ctx.checkCancelled();
  // three searches at the same time, aimed at Indonesian shops: marketplaces first, then the open web in Indonesia
  const broad = L.broad_query;
  const queries: [string, J][] = [
    [base, { includeDomains: MARKET_DOMAINS }],
    [`jual ${base} harga rupiah`, { country: "indonesia" }],
    [`jual ${base} toko resmi garansi indonesia`, { country: "indonesia" }],
  ];
  if (broad && broad.toLowerCase() !== base.toLowerCase()) {
    // same KIND of item, any brand: only to learn the usual market price
    queries.push([`jual ${broad} harga`, { includeDomains: MARKET_DOMAINS }]);
  }
  const { groups, errors, budget } = await ctx.searchMany(queries, 6);
  const found = groups.slice(0, 3).flat();
  const broadEvs = groups[3] ?? [];
  if (budget) L.limitations.push("Batas pencarian misi tercapai sebelum semua sumber diperiksa.");
  if (errors.length) L.limitations.push(tx("Layanan pencarian sedang gangguan; sebagian pencarian alternatif tidak dijalankan.", "The search service had a problem; some alternative searches were not run."));
  const seenIds = new Set<string>();
  let evs: Evidence[] = [];
  const origUrl = String(ctx.m.input.url ?? "");
  const origPath = pathOf(origUrl).replace(/\/+$/, "");
  const origKey = listingKey(origUrl);
  const origShop = shopKey(origUrl);
  let skippedArticles = 0;
  for (const e of found) {
    if (seenIds.has(e.evidence_id)) continue;
    seenIds.add(e.evidence_id);
    const u = e.source_url!;
    if (origPath && (pathOf(u).replace(/\/+$/, "") === origPath || (origKey && listingKey(u) === origKey))) continue; // the listing itself
    if (origShop && shopKey(u) === origShop) continue; // another product of the same store is not 'another store'
    if (L.listing_urls.includes(u)) continue;
    if (!isShopSource(u, e.title || "")) {
      skippedArticles++; // news, comparisons and reviews: a price there is not an offer
      continue;
    }
    evs.push(e);
  }
  evs = evs.map((e, i) => [e, i] as const).sort((a, b) => shopPriority(a[0].source_url!) - shopPriority(b[0].source_url!) || a[1] - b[1]).map(([e]) => e);
  // product pages (marketplaces and shops' own product pages) go through the page reader in one request; other shop
  // pages are read directly; social posts stay snippets
  const urlOf = (e: Evidence) => e.source_url!;
  const market = evs.filter((e) => shopPriority(urlOf(e)) === 0).slice(0, 4).map(urlOf);
  market.push(...evs.filter((e) => shopPriority(urlOf(e)) === 1 && classifyLink(urlOf(e)).kind === "web_store").slice(0, 2).map(urlOf));
  const direct = evs
    .filter((e) => !market.includes(urlOf(e)) && classifyLink(urlOf(e)).kind === "web_store" && shopPriority(urlOf(e)) < 3)
    .slice(0, 3)
    .map(urlOf);
  await ctx.checkCancelled();
  const [fDirect, fMarket, ref] = await Promise.all([
    ctx.fetchMany(direct),
    readMany(ctx, market),
    broadEvs.length ? marketReference(ctx, L, broadEvs) : Promise.resolve(null),
  ]);
  if (ref || L.market_ref === undefined) L.market_ref = ref; // a second search (agent mode) keeps the reference found earlier
  const pages = new Map<string, FetchedPage | Error>([...fDirect, ...fMarket]);
  const dead = new Set<string>();
  for (const [u, page] of pages) {
    if (page instanceof Error) continue;
    const eid = ctx.urlEv.get(u);
    if (!eid) continue;
    if (DEAD_PAGE.test(page.text.slice(0, 3000)) && !hasIdrPrice(page.text)) {
      dead.add(eid); // removed listing: the search snippet's old price is not a live offer
      continue;
    }
    ctx.fulltext.set(eid, focusText(page.text));
  }
  evs = evs.filter((e) => !dead.has(e.evidence_id));
  let cands: Candidate[] = [];
  const rejected: Rejected = {};
  const reject = (why: string) => (rejected[why] = (rejected[why] ?? 0) + 1);
  if (skippedArticles) rejected[WHY.article] = skippedArticles;
  if (dead.size) rejected[WHY.dead] = dead.size;
  if (evs.length) {
    let raw: J;
    try {
      raw = await ctx.llmJson(
        "offers",
        'Task: from the evidence items, list explicit purchase offers for the reference product. Return {"offers":[{"evidence_id","merchant","product":{"name","type","brand","model","variant","storage","ram","condition"},' +
          '"price":number,"price_text":string,"shipping_cost":number|null,"availability":"known_available|known_unavailable|unknown","warranty_return_claims":[string],"payment_protection_text":string|null,' +
          '"store_rating_text":string|null,"rating_count_text":string|null,"sold_text":string|null,"store_label_text":string|null}]}. ' +
          'condition: "new" when the text says baru/new/BNIB/segel/garansi resmi, "used" for bekas/second/seken, "refurbished" for refurbish/rekondisi, else unknown. ' +
          "Only include an offer if it sells the SAME KIND of item as the reference product and its price is explicitly written in that item's text in Indonesian rupiah. " +
          "Skip pages about other kinds of products, news, reviews or listicles. product.type = kind of item as a short Indonesian noun. " +
          'price_text = the price exactly as written (e.g. "Rp45.000"). At most 8 offers. ' +
          'The *_text fields are copied exactly as written in that item\'s text (e.g. "4.9", "2,1rb ulasan", "500+ terjual", "Official Store"); null when not written there.',
        untrusted(
          `Reference product: ${productLabel(p)} (kind of item: ${p.type || "unknown"}; brand: ${p.brand || "unknown"}; model: ${p.model || "unknown"})\n` +
            `Evidence items:\n${ctx.evidenceBrief(evs.slice(0, 10), 2600)}`,
        ),
      );
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      raw = {};
      L.limitations.push(tx("Layanan AI sedang gangguan saat membaca penawaran alternatif; alternatif tidak dapat dibandingkan.", "The AI service had a problem reading alternative offers; alternatives cannot be compared."));
    }
    const dedupe = new Set<string>();
    for (const o of (Array.isArray(raw.offers) ? raw.offers : []).slice(0, 8) as J[]) {
      const ev = ctx.evidence.get(String(o?.evidence_id));
      const price = parseMoney(o?.price);
      if (!ev || price === null || price.lte(0)) continue;
      const u = ev.source_url!;
      if (!isShopSource(u, ev.title || "")) {
        reject(WHY.article);
        continue;
      }
      const esrc = classifyLink(u);
      if (esrc.kind === "marketplace" && !isProductPage(u)) {
        reject(WHY.listingPage);
        continue; // a search or category page lists many stores: its price does not belong to one seller
      }
      const win = idrPriceWindow(price, ctx.fulltext.get(ev.evidence_id) ?? "");
      if (!win) {
        reject(WHY.noRupiah);
        continue; // not literally present as rupiah in the evidence: dropped (anti-hallucination, no foreign currency)
      }
      let merchant = str(o.merchant) || domain(u);
      if (esrc.kind === "marketplace" && PLATFORM_NAMES.has(merchant.toLowerCase())) {
        // the platform is not the store: use the store handle in the link, else say plainly that the name is unknown
        merchant = shopNameFromUrl(u) || tx(`Penjual di ${esrc.platform} (nama toko tidak terbaca)`, `Seller on ${esrc.platform} (store name not read)`);
      }
      const storeId = shopKey(u) || merchant.toLowerCase();
      const dk = `${storeId}|${price.toString()}`;
      if (dedupe.has(dk) || (L.seller && merchant.toLowerCase() === L.seller.toLowerCase())) continue;
      dedupe.add(dk);
      Object.assign(ev, {
        excerpt: win.slice(0, 600),
        confidence: "medium",
        limitations: [...ev.limitations, tx("harga tertulis di sumber; keaslian penawaran belum diverifikasi", "price written in the source; the offer's authenticity is not verified")],
      });
      await ctx.repo.addEvidence(ctx.mid, ev.evidence_id, ev);
      const cp = normalizeListing({ product: o.product && typeof o.product === "object" ? o.product : {} }).product;
      const m = matchProduct(attrs(p), attrs(cp), p.category);
      if (m.matchClass === "rejected") {
        reject(WHY.different);
        continue;
      }
      cands.push({
        offer_id: "",
        merchant,
        url: u,
        evidence_id: ev.evidence_id,
        price,
        shipping: parseMoney(o.shipping_cost),
        availability: o.availability === "known_available" || o.availability === "known_unavailable" ? o.availability : "unknown",
        match: m,
        claims: (Array.isArray(o.warranty_return_claims) ? o.warranty_return_claims : []).map((x: unknown) => String(x).slice(0, 120)).slice(0, 4),
        name: cp.name,
        platform: esrc.kind === "marketplace" ? esrc.platform : domain(u),
        payment_text: str(o.payment_protection_text, 160),
        rep: offerReputation(o, ctx.fulltext.get(ev.evidence_id) ?? "", merchant),
      });
    }
  }
  // prices far from the MARKET (not from the listing being checked, which may itself be the odd one) are probably another product
  let keep: Candidate[];
  if (cands.length >= 3) {
    const mid = medianDec(cands.map((c) => c.price));
    keep = cands.filter((c) => c.price.gte(mid.times("0.25")) && c.price.lte(mid.times(4)));
  } else if (L.price) {
    keep = cands.filter((c) => c.price.gte(L.price!.times("0.1")) && c.price.lte(L.price!.times(10)));
  } else keep = cands;
  for (let i = 0; i < cands.length - keep.length; i++) reject(WHY.farPrice);
  cands = sortCandidates(keep);
  return { cands, rejected };
}

/** Best match first, then cheapest; offer ids follow that order. */
export function sortCandidates(cands: Candidate[]): Candidate[] {
  const out = [...cands].sort((a, b) => CLASS_ORDER[a.match.matchClass]! - CLASS_ORDER[b.match.matchClass]! || a.price.comparedTo(b.price));
  out.forEach((c, i) => (c.offer_id = `alt${i + 1}`));
  return out;
}

export { Decimal };
