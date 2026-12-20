/**
 * Ports of test_smart_compare.py, test_smart_sources.py and test_store_assessment.py: what counts as an alternative,
 * cheaper/premium groups, the plain-language block, the page reader, market reference, and how the store is judged.
 */
import { D } from "@ventra/core";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/env.js";
import type { Mission } from "../src/db/schema.js";
import type { Repo } from "../src/db/repo.js";
import {
  DEAD_PAGE,
  foreignSource,
  isProductPage,
  isShopSource,
  listingKey,
  readerSkipped,
  shopKey,
  shopNameFromUrl,
  shopPriority,
} from "../src/missions/smart/common.js";
import { isUrgency, normalizeListing } from "../src/missions/smart/listing.js";
import { priceAboveMarket } from "../src/missions/smart/seller.js";
import { Ctx } from "../src/pipeline/ctx.js";
import { FetchError, ProviderError } from "../src/pipeline/errors.js";
import { hasBanned } from "../src/pipeline/validator.js";
import type { FetchedPage, Json, Reader, Search, SearchResult } from "../src/providers/index.js";
import { FakeFetcher, FakeLLM, FakeSearch, items } from "./fakes.js";
import { useTestDb } from "./helpers.js";
import { events, mkUpload, report, RESULTS, runMission, sandalListing, sandalLlm, smartApp, SP_SEARCH, spLlm } from "./smart-fixtures.js";

useTestDb();

const json = (x: unknown) => JSON.stringify(x);

class PageReader implements Reader {
  urls: string[] = [];
  constructor(public text = "Sandal Eiger Kinabalu 42 Rp 1.000.000 Toko Gunung Rating toko 4.8 (650 penilaian) Bergabung 3 tahun lalu") {}
  async read(url: string): Promise<FetchedPage> {
    this.urls.push(url);
    return { url, title: "", text: this.text, structured: {}, via: "reader" };
  }
  async readMany(urls: string[]) {
    return new Map(await Promise.all(urls.map(async (u) => [u, await this.read(u)] as const)));
  }
}

function bareCtx(fetcher: { fetch(url: string): Promise<FetchedPage> }, reader: Reader | null) {
  const config = loadConfig({ NODE_ENV: "test", MISSION_MAX_FETCHES: "20" });
  return new Ctx({} as Repo, config, { llm: null, search: null, fetcher, reader }, { id: "m", owner: "o", input: {} } as unknown as Mission);
}

describe("alternatives and comparison (sandal regression)", () => {
  async function runSandal() {
    const { t, h } = await smartApp(sandalLlm(), new FakeSearch([["sandal eiger", RESULTS]]));
    const { mid, m } = await runMission(t, h, "smart_purchase", { upload_ids: [await mkUpload(t, h)] });
    expect(m.status, json(m)).toBe("completed");
    return report(t, h, mid);
  }

  it("other currencies and other kinds of item are never alternatives", async () => {
    const r = await runSandal();
    const merchants = r.offers.map((o: any) => String(o.merchant));
    expect(merchants.some((m: string) => m.includes("Hero") || m.includes("heromoto") || m.toLowerCase().includes("motor")), json(merchants)).toBe(false);
    expect(r.simple.ignored_results).toBeGreaterThanOrEqual(2);
    expect(r.simple.ignored_reasons.some((x: string) => x.includes("rupiah"))).toBe(true);
  });

  it("cheaper and premium groups from structured data", async () => {
    const r = await runSandal();
    const comp = r.comparison;
    expect(comp.cheaper.map((x: any) => x.merchant)).toEqual(["Toko Sandal Jaya"]);
    expect(comp.cheaper[0]).toMatchObject({ diff_rp: "80000", diff_sign: "-", diff_pct: -8.0 });
    expect(comp.premium.map((x: any) => x.merchant)).toEqual(["Eiger Official Store"]);
    const pr = comp.premium[0];
    expect(pr.diff_pct).toBe(15.0);
    expect(pr.advantages.length).toBeGreaterThanOrEqual(2);
    expect(pr.you_get).toBeTruthy();
    expect(comp.max_premium_pct).toBe(30);
    const evidence = new Set(r.evidence.map((e: any) => e.evidence_id));
    for (const g of ["cheaper", "premium"]) for (const x of comp[g]) for (const e of x.evidence_ids) expect(evidence.has(e)).toBe(true);
    expect(hasBanned(json(comp))).toBe(false);
    expect(json(comp)).not.toContain("terjamin");
  });

  it("plain-language block", async () => {
    const r = await runSandal();
    const s = r.simple;
    expect(s.headline && s.meaning && s.tips.length).toBeTruthy();
    expect(s.label).toBe("INFORMASI BELUM CUKUP");
    expect(s.product.name).toBe("Sandal Eiger Kinabalu 42");
    expect(s.product.price).toBe("1000000");
    expect(s.searched_for).toBe("sandal Eiger Kinabalu 42");
    const rows = Object.fromEntries(s.facts.map((f: any) => [f.label, f]));
    expect(rows["Rating toko"].value).toBe("Tidak ditemukan");
    expect(rows["Nama toko"].value).toBe("Sandal Murah Kita");
    const shown = [...s.facts.map((f: any) => f.value), ...s.facts.map((f: any) => f.status_text), ...s.good, ...s.watch, ...s.tips, s.headline, s.meaning];
    expect(shown.every((x: unknown) => typeof x === "string" && x && x !== "None" && x !== "null")).toBe(true);
    expect(r.layout_version).toBe(2);
  });

  it("a JavaScript marketplace page is read through the page reader", async () => {
    const reader = new PageReader();
    const llm = sandalLlm();
    llm.handlers.listing = () => ({
      ...sandalListing(),
      store: { rating: { text_as_seen: "4.8" }, rating_count: { text_as_seen: "650 penilaian" }, joined: { text_as_seen: "Bergabung 3 tahun lalu" } },
    });
    const { t, h } = await smartApp(llm, new FakeSearch([["sandal eiger", RESULTS]]), { fetcher: new FakeFetcher(), reader });
    const { mid, m } = await runMission(t, h, "smart_purchase", { url: "https://www.tokopedia.com/tokogunung/sandal-eiger-kinabalu-42" });
    expect(m.status, json(m)).toBe("completed");
    expect(reader.urls.length).toBeGreaterThan(0);
    const rows = Object.fromEntries((await report(t, h, mid)).simple.facts.map((f: any) => [f.label, f]));
    expect(rows["Rating toko"]).toMatchObject({ value: "4.8", status: "verified" });
  });

  it("readPage falls back to the reader and keeps the direct reason", async () => {
    const bad = { fetch: async () => Promise.reject(new FetchError("page has too little readable text (login wall or dynamic page); a screenshot is needed")) };
    const page = await bareCtx(bad, new PageReader()).readPage("https://www.tokopedia.com/a/b");
    expect(page.via).toBe("reader");
    expect(page.text).toContain("Rating toko 4.8");
    const badReader: Reader = {
      read: async () => Promise.reject(new FetchError("page reader returned HTTP 502")),
      readMany: async () => new Map(),
    };
    await expect(bareCtx(bad, badReader).readPage("https://www.tokopedia.com/a/b")).rejects.toThrow("too little readable text");
  });

  it("a page with only structured data is enriched by the reader when asked", async () => {
    const direct: FetchedPage = { url: "u", title: "t", text: "Data terstruktur halaman: Nama produk: X; Harga: Rp 100.", structured: { name: "X", price: "100" }, via: "direct" };
    const reader = new PageReader("Toko X Follow 4.9(9 rb)");
    const ctx = bareCtx({ fetch: async () => direct }, reader);
    const page = await ctx.readPage("u", true);
    expect(page.via).toBe("direct+reader");
    expect(page.text).toContain("4.9(9 rb)");
    expect(page.text.startsWith("Data terstruktur")).toBe(true);
    expect((await ctx.readPage("u")).via).toBe("direct"); // no enrichment unless asked
    expect(reader.urls).toHaveLength(1);
    const failing = bareCtx({ fetch: async () => Promise.reject(new FetchError("page has too little readable text")) }, reader);
    expect((await failing.readPage("u")).via).toBe("reader");
  });

  it("the validator bans quality guarantees", () => {
    for (const t of ["Kualitas terjamin!", "Produk terjamin kualitasnya", "Barang pasti asli", "Dijamin puas"]) expect(hasBanned(t), t).toBe(true);
    expect(hasBanned("VENTRA tidak dapat menjamin bahwa penjual aman.")).toBe(false);
  });

  it("an unreadable marketplace link is still analysed without asking the user", async () => {
    // nothing readable and nothing indexed: the mission goes on from the title in the link, with the price marked unknown
    const { t, h } = await smartApp(new FakeLLM(), new FakeSearch(), { fetcher: new FakeFetcher() });
    const { mid, m } = await runMission(t, h, "smart_purchase", { url: "https://www.tokopedia.com/gundalaphone/iphone-16-plus-garansi-resmi-1731383321694668026" });
    expect(m.status, json(m)).toBe("completed");
    const s = (await report(t, h, mid)).simple;
    expect(s.product.price).toBeNull();
    expect(s.product.name).toBe("iphone 16 plus garansi resmi");
    expect(s.product.seller).toBe("gundalaphone");
    expect(s.watch[0]).toContain("Harga listing ini tidak terbaca");
    expect(s.facts).toContainEqual({ label: "Nama toko", value: "gundalaphone", status: "user_provided", status_text: "Dari tautan (belum dicek)" });
  });
});

describe("which pages may carry an offer", () => {
  it("news, reviews and comparisons are not shops", () => {
    for (const u of [
      "https://www.liputan6.com/tekno/read/6137685/iphone-16-turun-harga",
      "https://inet.detik.com/consumer/d-8101345/harga-iphone",
      "https://www.batamnews.co.id/berita-125804-harga-iphone-turun",
      "https://www.blibli.com/promosi/iphone-16-plus-vs-iphone-17-hta",
      "https://www.dailybandung.com/2025/12/01/daftar-harga-iphone-terbaru",
    ]) {
      expect(isShopSource(u), u).toBe(false);
    }
    expect(isShopSource("https://example.id/x", "iPhone 16 Plus vs iPhone 17, Layar Besar atau Fitur Baru?")).toBe(false);
    expect(isShopSource("https://www.tokopedia.com/tokosandal/eiger-kinabalu-42", "Sandal Eiger Kinabalu 42 - Toko Sandal Jaya")).toBe(true);
    expect(isShopSource("https://bstore.co.id/product/iphone-16-plus-128gb-new-unit-garansi-resmi")).toBe(true);
  });

  it("foreign shops and reading priority", () => {
    expect(foreignSource("https://heromoto.co.uk/bikes")).toBe(true);
    expect(foreignSource("https://www.apple.com/ca/shop/buy-iphone/iphone-16")).toBe(true);
    expect(foreignSource("https://www.klarna.com/de/shopping/pl/cl1/1")).toBe(true);
    expect(foreignSource("https://www.apple.com/id/shop/buy-iphone/iphone-16")).toBe(false);
    expect(foreignSource("https://eiger.id/products/kinabalu")).toBe(false);
    expect(shopPriority("https://www.tokopedia.com/a/b-123")).toBe(0);
    expect(shopPriority("https://bstore.co.id/product/x")).toBe(1);
    expect(shopPriority("https://bstore.co.id/")).toBe(2);
    expect(shopPriority("https://jbhifi.com.au/products/x")).toBe(3);
  });

  it("a removed listing page is detected", () => {
    expect(DEAD_PAGE.test("Dikirim ke Jakarta Pusat Waduh, tujuanmu nggak ada! Mungkin kamu salah jalan")).toBe(true);
    expect(DEAD_PAGE.test("Apple iPhone 16 Plus Rp17.380.000 Terjual 50+")).toBe(false);
  });

  it("a label only in the meta description is not a verified badge", () => {
    const raw = { product: { name: "iPhone 16 Plus", brand: "Apple", model: "iPhone 16 Plus" }, price: { amount: 18132000 }, seller: { display_name: "Gundala Phone" }, store: { label: { text_as_seen: "Mall" } } };
    const page = "Data terstruktur halaman: Deskripsi: Beli iPhone 16 Plus di Gundala Phone Mall. Isi halaman: Gundala Phone Follow 4.9(9 rb)";
    const body = "Isi halaman: Gundala Phone Follow 4.9(9 rb)";
    expect(normalizeListing(raw, null, page).store.label?.status).toBe("verified"); // old behaviour
    expect(normalizeListing(raw, null, page, false, body).store.label).toBeNull();
  });

  it("price far above market", () => {
    const others = [D(25000), D(36000), D(50000)];
    expect(priceAboveMarket(D(1000000), others)!.eq(36000)).toBe(true);
    expect(priceAboveMarket(D(60000), others)).toBeNull();
    expect(priceAboveMarket(D(1000000), [D(25000), D(36000)])).toBeNull(); // too few comparables
  });

  it("listing and store keys", () => {
    const a = "https://shopee.co.id/KAMERA-SONY-A6000-i.242578876.3985713753";
    expect(listingKey(a)).toBe(listingKey("https://shopee.co.id/Sony-A6000-Fullsetbox-i.242578876.3985713753?x=1"));
    expect(listingKey(a)).toBe(listingKey("https://shopee.co.id/product/242578876/3985713753"));
    expect(shopKey(a)).toBe(shopKey("https://shopee.co.id/Lensa-i.242578876.111"));
    expect(shopKey(a)).not.toBe(shopKey("https://shopee.co.id/Lensa-i.9.111"));
    expect(shopKey("https://www.tokopedia.com/gundalaphone/iphone-16-plus-1731383321694668026")).toBe("tokopedia-shop:gundalaphone");
    expect(shopNameFromUrl("https://www.tokopedia.com/runningstorecam/kamera-sony-a6000-1732528660555793801")).toBe("runningstorecam");
    expect(isProductPage("https://shopee.co.id/product/242578876/3985713753")).toBe(true);
    expect(isProductPage("https://shopee.co.id/list/Sony/A6000/Kamera")).toBe(false);
    expect(isProductPage("https://shopee.co.id/search?keyword=sony+a6000")).toBe(false);
    expect(isProductPage("https://www.tokopedia.com/find/iphone-16-plus-teal")).toBe(false);
    expect(isProductPage("https://www.blibli.com/p/sony-a6000/ps--ABC-123")).toBe(true);
    expect(readerSkipped("https://shopee.co.id/x-i.1.2")).toBe(true);
    expect(readerSkipped("https://www.tokopedia.com/a/b")).toBe(false);
  });

  it("selling words are not urgency, but pay-now pressure is", () => {
    for (const t of ["TERLARIS SHOPEE!!! BEST SELLER", "100% ORI BEST QUALITY", "READY STOCK", "Promo"]) expect(isUrgency(t), t).toBe(false);
    for (const t of ["transfer hari ini juga", "stok terakhir, DP sekarang", "promo berakhir 1 jam lagi", "sisa 2 unit, buruan"]) expect(isUrgency(t), t).toBe(true);
  });
});

const EXACT: [string, string, string][] = [
  ["https://www.liputan6.com/lifestyle/read/1/sandal-hero-viral", "Sandal Hero viral di media sosial", "Sandal Hero rdm dijual Rp 950.000 kata netizen"],
  ["https://heromoto.co.uk/bikes", "Hero Motorcycles UK", "Hero Xpulse 200 motorcycle £1,799"],
];
const MARKET: [string, string, string][] = [
  ["https://www.tokopedia.com/tokoanak/sandal-jepit-anak-spiderman", "Sandal Jepit Anak Spiderman - Toko Anak", "Sandal jepit anak laki-laki Rp 25.000"],
  ["https://www.tokopedia.com/kidsfoot/sandal-jepit-anak-batman", "Sandal Jepit Anak Batman - Kids Foot", "Sandal jepit anak cowok karakter Rp 36.000"],
  ["https://shopee.co.id/Sandal-Jepit-Anak-i.1.2", "Sandal Jepit Anak Karakter", "Sandal jepit anak Rp 49.900 terjual 1rb+"],
  ["https://www.tokopedia.com/grosir/sandal-jepit-anak-lusin", "Sandal Jepit Anak 1 Lusin", "Grosir 12 pasang Rp 240.000"],
];

function marketLlm() {
  const offers = (user: string) => ({
    offers: items(user).flatMap((it) => {
      const m = /Rp ([\d.]+)/.exec(String(it.text));
      return m
        ? [{ evidence_id: it.id, merchant: String(it.title).split(" - ").at(-1), price: m[1], availability: "unknown", product: { type: "sandal jepit anak", brand: "Hero", model: "rdm", condition: "new" } }]
        : [];
    }),
  });
  const marketPrices = (user: string) => {
    const out: Json[] = items(user).flatMap((it) => {
      const m = /Rp ([\d.]+)/.exec(String(it.text));
      return m && !String(it.text).includes("Grosir") ? [{ evidence_id: it.id, name: it.title, price: m[1]!.replaceAll(".", "") }] : [];
    });
    out.push({ evidence_id: "E999", name: "made up", price: 10 }); // unknown evidence: dropped
    return { items: out };
  };
  return new FakeLLM({
    listing: {
      product: { name: "jepit anak cowo Hero rdm model UK 30", type: "sandal jepit anak", brand: "Hero", model: "rdm", variant: "UK 30", condition: "new", category: "generic" },
      search_query: "sandal anak Hero rdm",
      broad_query: "sandal jepit anak",
      platform_seen: "Shopee",
      price: { amount: 1000000, text_as_seen: "Rp1.000.000" },
      seller: { display_name: null, claims: [] },
      payment_requested: "marketplace_checkout",
      urgency_language: [],
      readable: true,
      warranty_return_claims: [],
    },
    offers,
    market_prices: marketPrices,
    summary: { summary: "Harga penawaran ini jauh di atas harga sandal sejenis." },
  });
}

const SHOPEE_URL = "https://shopee.co.id/KAMERA-SONY-A6000-FULLSETBOX-MULUSS-100-ORI-i.242578876.3985713753";
const SHOPEE_RESULTS: [string, string, string][] = [
  ["https://shopee.co.id/Sony-A6000-Fullsetbox-i.242578876.3985713753", "Jual KAMERA SONY A6000 FULLSETBOX MULUSS 100% ORI", "KAMERA SONY A6000 FULLSETBOX MULUSS 100% ORI Rp5.699.000 4.9 terjual 1RB+"],
  ["https://shopee.co.id/Lensa-Sony-i.1.2", "Lensa Sony 50mm", "Lensa Sony 50mm Rp2.000.000"],
];
const camera = { name: "KAMERA SONY A6000", type: "kamera", brand: "Sony", model: "A6000", condition: "used", category: "generic" };
const cameraListing = (o: Json = {}) => ({
  product: camera,
  search_query: "kamera Sony A6000",
  price: { amount: 5699000, text_as_seen: "Rp5.699.000" },
  seller: { display_name: null, claims: [] },
  payment_requested: "unknown",
  urgency_language: [],
  readable: true,
  warranty_return_claims: [],
  ...o,
});

describe("market reference and search-based listings", () => {
  it("a screenshot gets a market reference that flags a price far above market", async () => {
    const search = new FakeSearch([
      ["sandal jepit anak", MARKET],
      ["hero rdm", EXACT],
    ]);
    const { t, h } = await smartApp(marketLlm(), search);
    const { mid, m } = await runMission(t, h, "smart_purchase", { upload_ids: [await mkUpload(t, h)] });
    expect(m.status, json(m)).toBe("completed");
    const r = await report(t, h, mid);
    const s = r.simple;
    expect(s.product.platform).toBe("Shopee");
    expect(s.product.source).toBe("Screenshot halaman Shopee");
    expect(s.market.count).toBe(3);
    expect(s.market.median).toBe("36000");
    expect(s.market).not.toHaveProperty("_prices");
    expect(new Set(s.market.examples.map((x: any) => x.price))).toEqual(new Set(["25000", "36000", "49900"]));
    expect(s.watch.some((w: string) => w.includes("jauh di atas harga produk sejenis"))).toBe(true);
    expect(s.ignored_reasons.some((x: string) => x.includes("sumbernya artikel/berita"))).toBe(true);
    expect(r.offers.some((o: any) => (o.url ?? "").includes("liputan6") || (o.url ?? "").includes("heromoto"))).toBe(false);
    expect(s.tips.some((x: string) => x.includes("checkout resmi Shopee"))).toBe(true);
    expect(search.queries.some((q) => q.startsWith("jual sandal jepit anak"))).toBe(true);
  });

  it("an unreadable Shopee link is read from search results without asking the user", async () => {
    const llm = new FakeLLM({
      listing: (user: string) => {
        expect(user).toContain("listing yang sama");
        expect(user).not.toContain("Lensa Sony"); // only results about THIS listing reach the model
        return cameraListing({
          product: { ...camera, name: "KAMERA SONY A6000 FULLSETBOX" },
          product_stats: { rating: { text_as_seen: "4.9" }, sold: { text_as_seen: "1RB+" } },
        });
      },
      offers: { offers: [] },
      summary: { summary: "Data listing diambil dari hasil pencarian." },
    });
    const { t, h } = await smartApp(llm, new FakeSearch([["kamera sony a6000", SHOPEE_RESULTS]]));
    const { mid, m } = await runMission(t, h, "smart_purchase", { url: SHOPEE_URL });
    expect(m.status, json(m)).toBe("completed"); // no 'Perlu informasi tambahan' form
    const s = (await report(t, h, mid)).simple;
    expect(s.product.price).toBe("5699000");
    expect(s.product.source).toBe("Tautan Shopee (dibaca dari hasil pencarian)");
    const facts = Object.fromEntries(s.facts.map((f: any) => [f.label, f]));
    expect(facts["Rating produk"]).toMatchObject({ status: "unverified", status_text: "Dari hasil pencarian (belum dicek)" });
    expect(s.good.some((g: string) => g.includes("Rating"))).toBe(false); // numbers from search snippets never reassure
  });

  it("search pages, the same store and platform names are not alternative stores", async () => {
    const results: [string, string, string][] = [
      ["https://shopee.co.id/search?keyword=sony+a6000", "Jual sony a6000", "KAMERA SONY A6000 Rp5.499.000"],
      ["https://shopee.co.id/Sony-A6000-Lain-i.242578876.555", "Sony A6000 lensa kit", "Sony A6000 lensa kit Rp6.000.000"], // same store
      ["https://www.tokopedia.com/storea/sony-a6000-body-1", "Sony A6000 - Store A", "Sony A6000 Rp6.100.000"],
      ["https://www.tokopedia.com/storeb/sony-a6000-body-2", "Sony A6000 - Store B", "Sony A6000 Rp6.100.000"], // same price, other store
    ];
    const offers = (user: string) => ({
      offers: items(user).map((it) => ({
        evidence_id: it.id,
        merchant: String(it.url).includes("shopee") ? "Shopee" : "Tokopedia",
        price: /Rp([\d.]+)/.exec(String(it.text))![1],
        availability: "unknown",
        product: { type: "kamera", brand: "Sony", model: "A6000", condition: "used" },
      })),
    });
    const llm = new FakeLLM({ listing: cameraListing(), offers, summary: { summary: "Ringkasan penawaran kamera dari beberapa toko." } });
    const search = new FakeSearch([["kamera sony a6000", [...results, SHOPEE_RESULTS[0]!]]]);
    const { t, h } = await smartApp(llm, search);
    const { mid } = await runMission(t, h, "smart_purchase", { url: SHOPEE_URL });
    const r = await report(t, h, mid);
    const alts = r.offers.filter((o: any) => !o.is_original);
    expect(alts.map((o: any) => o.merchant).sort(), json(alts)).toEqual(["storea", "storeb"]); // store handle instead of 'Tokopedia'; both kept
    expect(alts.some((o: any) => (o.url ?? "").includes("242578876"))).toBe(false); // the listing itself and its store are excluded
    expect(r.simple.ignored_reasons.some((x: string) => x.includes("halaman daftar/pencarian"))).toBe(true);
    expect(search.queries.some((q) => q.toLowerCase().startsWith('"shopee"') || q.toLowerCase().startsWith('"tokopedia"'))).toBe(false);
  });
});

// ---- test_store_assessment ------------------------------------------------------------------------------------------
const TOKO_URL = "https://www.tokopedia.com/tokoa/iphone-13-128gb";
const TOKO_PAGE =
  "Apple iPhone 13 128GB Garansi Resmi - TokoA Official Store. Harga Rp 11.500.000. Rating toko 4.9 (2,5rb penilaian). " +
  "Bergabung 4 tahun lalu. Jakarta Barat. Produk: 4.9 dari 1,3rb ulasan, 10RB+ terjual. Bayar aman lewat checkout Tokopedia.";
const STAT = (t: string | null) => ({ text_as_seen: t });

function listingWithStore(seller = "TokoA", over: Json = {}): Json {
  return {
    product: { brand: "Apple", model: "iPhone 13", storage: "128GB", condition: "new", category: "phone" },
    price: { amount: 11500000, text_as_seen: "Rp 11.500.000" },
    seller: { display_name: seller, claims: [] },
    payment_requested: "marketplace_checkout",
    urgency_language: [],
    readable: true,
    warranty_return_claims: ["Garansi Resmi"],
    store: {
      rating: STAT("4.9"),
      rating_count: STAT("2,5rb penilaian"),
      label: STAT("Official Store"),
      joined: STAT("Bergabung 4 tahun lalu"),
      location: STAT("Jakarta Barat"),
      sold: STAT(null),
    },
    product_stats: { rating: STAT("4.9"), review_count: STAT("9.999 ulasan"), sold: STAT("10RB+ terjual") }, // 9.999 is NOT on the page
    ...over,
  };
}

const trustNoPaymentInfo = (user: string) => {
  const ids = items(user).map((i) => i.id);
  return { seller_identity: { resolved: true, same_entity_evidence_ids: ids }, indicators: [], payment_protection_documented: null };
};

class BrokenSearch implements Search {
  queries: string[] = [];
  async search(query: string): Promise<SearchResult[]> {
    this.queries.push(query);
    throw new ProviderError("search provider returned HTTP 503");
  }
}

describe("store assessment", () => {
  it("a marketplace page with verified store data", async () => {
    const llm = spLlm();
    Object.assign(llm.handlers, { listing: listingWithStore(), trust: trustNoPaymentInfo });
    const { t, h } = await smartApp(llm, new FakeSearch(SP_SEARCH), { fetcher: new FakeFetcher({ [TOKO_URL]: TOKO_PAGE }) });
    const { mid, m } = await runMission(t, h, "smart_purchase", { url: TOKO_URL });
    expect(m.status, json(m)).toBe("completed");
    const r = await report(t, h, mid);
    const inds = Object.fromEntries(r.risk.indicators.map((i: any) => [i.code, i]));
    for (const c of ["official_store_label", "strong_store_rating", "long_store_history"]) expect(inds, c).toHaveProperty(c);
    for (const k of ["official_store_label", "strong_store_rating"]) expect(inds[k]).toMatchObject({ polarity: "positive", severity: "low" });
    expect(["caution", "lower_risk"]).toContain(r.risk.status);
    const sec2 = r.sections[1].claims.map((x: any) => x.text).join(" ");
    expect(sec2).toContain("Rating toko: 4.9");
    expect(sec2).toContain("Label toko: Official Store");
    expect(sec2).toContain("10RB+ terjual");
    expect(json(r)).not.toContain("9.999"); // a number the model 'saw' but the page does not contain is dropped
    const orig = r.offers.find((o: any) => o.is_original);
    expect(orig.reputation).not.toBeNull();
    expect(orig.components.reputation).toBe(orig.reputation);
    const sec11 = r.sections[10].claims.map((x: any) => x.text).join(" ");
    expect(sec11).toContain("Perlindungan pembeli platform terdokumentasi"); // checkout on the marketplace page itself
    expect((await events(t, h, mid)).map((e) => e.payload?.task)).toContain("reputation");
    expect(json(r)).not.toContain("skor 0."); // no bare score number in the report text
    expect(json(r.sections)).not.toContain('"identical"');
  });

  it("screenshot good signs do not count, warning signs do", async () => {
    const shot = listingWithStore("Toko Baru Sekali", {
      payment_requested: "unknown",
      store: { rating: STAT("5.0"), rating_count: STAT("3 penilaian"), label: STAT("Official Store"), joined: STAT("Bergabung 1 bulan lalu"), sold: STAT("5RB+") },
      product_stats: { rating: STAT("5.0"), review_count: STAT("4 ulasan") },
    });
    const llm = spLlm();
    llm.handlers.listing = shot;
    const { t, h } = await smartApp(llm, new FakeSearch(SP_SEARCH));
    const { mid, m } = await runMission(t, h, "smart_purchase", { upload_ids: [await mkUpload(t, h)] });
    expect(m.status, json(m)).toBe("completed");
    const r = await report(t, h, mid);
    const codes = new Set(r.risk.indicators.map((i: any) => i.code));
    expect(codes.has("official_store_label") || codes.has("strong_store_rating")).toBe(false); // unverified reassurance is ignored
    expect(codes.has("few_reviews_high_rating") && codes.has("new_store_high_volume")).toBe(true); // unverified warnings still count
    expect(r.risk.status).not.toBe("lower_risk");
    expect(json(r)).toContain("belum dapat diverifikasi");
    expect(r.offers.find((o: any) => o.is_original).reputation).toBeNull(); // screenshot numbers never raise the score
  });

  it("an unreadable marketplace link uses the data typed by the user", async () => {
    const llm = spLlm();
    llm.handlers.parse_product = { brand: "Apple", model: "iPhone 13", storage: "128GB", condition: "new", category: "phone" };
    const { t, h } = await smartApp(llm, new FakeSearch(SP_SEARCH), { fetcher: new FakeFetcher() });
    const { mid, m } = await runMission(t, h, "smart_purchase", {
      url: "https://shopee.co.id/iPhone-13-i.1.2",
      manual: { product: "Apple iPhone 13 128GB baru", price: "11.400.000", seller: "TokoQ", store_rating: "4,2", sold: "50", store_label: "Star" },
    });
    expect(m.status, json(m)).toBe("completed");
    const r = await report(t, h, mid);
    const sec2 = r.sections[1].claims.filter((x: any) => x.text.startsWith("Rating toko"));
    expect(sec2.length).toBeGreaterThan(0);
    expect(sec2[0].kind).toBe("user_provided");
    expect(sec2[0].text).toContain("diisi pengguna");
  });

  it("a social link message names the platform", async () => {
    const { t, h } = await smartApp(new FakeLLM(), new FakeSearch(), { fetcher: new FakeFetcher() });
    const { m } = await runMission(t, h, "smart_purchase", { url: "https://www.facebook.com/marketplace/item/123" });
    expect(m.status).toBe("waiting_for_input");
    expect(m.question.message).toContain("Facebook");
  });

  it("uses an exact public search result for a social link before asking for manual details", async () => {
    const url = "https://www.facebook.com/marketplace/item/123";
    const search = new FakeSearch([
      [url, [[url, "Apple iPhone 13 128GB - Toko Murah123", "Apple iPhone 13 128GB baru Rp 6.000.000; Toko Murah123"]]],
      ...SP_SEARCH,
    ]);
    const { t, h } = await smartApp(spLlm(), search, { fetcher: new FakeFetcher() });
    const { mid, m } = await runMission(t, h, "smart_purchase", { url });
    expect(m.status, json(m)).toBe("completed");
    const s = (await report(t, h, mid)).simple;
    expect(s.product.name).toContain("iPhone 13");
    expect(s.product.price).toBe("6000000");
    expect(s.product.source).toContain("hasil pencarian");
  });

  it("a search outage still produces an honest report", async () => {
    const llm = spLlm();
    llm.handlers.listing = listingWithStore("TokoZ", { payment_requested: "unknown" });
    const { t, h } = await smartApp(llm, new BrokenSearch());
    const { mid, m } = await runMission(t, h, "smart_purchase", { upload_ids: [await mkUpload(t, h)] });
    expect(m.status, json(m)).toBe("completed");
    const r = await report(t, h, mid);
    expect(json(r)).toContain("Layanan pencarian sedang gangguan");
    expect(r.risk.status).toBe("insufficient_information");
    expect(r.simple.meaning).toContain("identitas toko belum bisa dicocokkan");
    expect(r.simple.meaning).toContain("0 sumber independen");
    expect(r.offers).toHaveLength(1);
  });
});
