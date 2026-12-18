/** Ports of test_pipeline.py and test_link_source.py: the real Smart Purchase and Business Starter pipelines end to end. */
import { D, parseMoney, priceWindow } from "@ventra/core";
import { describe, expect, it } from "vitest";
import { classifyLink } from "../src/missions/link-source.js";
import { DISCLAIMER, validateReport } from "../src/pipeline/validator.js";
import { FakeFetcher, FakeLLM, FakeSearch, items } from "./fakes.js";
import { useTestDb } from "./helpers.js";
import { call, getMission, mkUpload, report, runMission, smartApp, SP_SEARCH, spLlm, events } from "./smart-fixtures.js";

useTestDb();

describe("link classification", () => {
  const cases: [string, string, string][] = [
    ["https://shopee.co.id/Produk-i.123.456", "marketplace", "Shopee"],
    ["https://shope.ee/abc", "marketplace", "Shopee"],
    ["https://id.shp.ee/xyz", "marketplace", "Shopee"],
    ["https://www.tokopedia.com/toko/produk", "marketplace", "Tokopedia"],
    ["https://tokopedia.link/abc", "marketplace", "Tokopedia"],
    ["https://vt.tokopedia.com/t/abc", "marketplace", "TikTok Shop"],
    ["https://shop.tiktok.com/view/product/1", "marketplace", "TikTok Shop"],
    ["https://www.lazada.co.id/products/x.html", "marketplace", "Lazada"],
    ["https://s.lazada.co.id/abc", "marketplace", "Lazada"],
    ["https://www.blibli.com/p/x", "marketplace", "Blibli"],
    ["https://www.bukalapak.com/p/x", "marketplace", "Bukalapak"],
    ["https://www.zalora.co.id/x", "marketplace", "Zalora"],
    ["https://www.facebook.com/marketplace/item/1", "social", "Facebook"],
    ["https://m.facebook.com/x", "social", "Facebook"],
    ["https://fb.me/x", "social", "Facebook"],
    ["https://www.instagram.com/p/x", "social", "Instagram"],
    ["https://wa.me/628123", "social", "WhatsApp"],
    ["https://api.whatsapp.com/send?phone=1", "social", "WhatsApp"],
    ["https://www.tiktok.com/@a/video/1", "social", "TikTok"],
    ["https://x.com/a/status/1", "social", "X (Twitter)"],
    ["https://t.me/jualan", "social", "Telegram"],
    ["https://tokoku.example.com/produk", "web_store", "tokoku.example.com"],
  ];
  it.each(cases)("%s -> %s %s", (url, kind, platform) => {
    const r = classifyLink(url);
    expect([r.kind, r.platform]).toEqual([kind, platform]);
  });

  it.each(["ftp://shopee.co.id/x", "javascript:alert(1)", "https://127.0.0.1/x", "http://localhost:8000/x", "https://intranet/x", "https://printer.local/x", "", "https://[::1]/x"])(
    "unsupported: %s",
    (url) => {
      const r = classifyLink(url);
      expect(r.kind).toBe("unsupported");
      expect(r.message).toBeTruthy();
    },
  );

  it("removes tracking parameters but keeps product ids", () => {
    const r = classifyLink("https://shopee.co.id/item?itemid=55&shopid=7&utm_source=ig&spm=a.b&sp_atk=z&fbclid=q");
    expect(r.normalized_url).toContain("itemid=55");
    expect(r.normalized_url).toContain("shopid=7");
    for (const t of ["utm_", "spm=", "sp_atk", "fbclid"]) expect(r.normalized_url).not.toContain(t);
  });

  it("parseMoney and priceWindow", () => {
    expect(parseMoney("Rp 12.999.000")!.eq(12999000)).toBe(true);
    expect(parseMoney("12,5")!.eq(D("12.5"))).toBe(true);
    expect(parseMoney(null)).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(priceWindow(D(50000), "casing Rp 50.000 di toko")).not.toBeNull();
    expect(priceWindow(D(50001), "casing Rp 50.000 di toko")).toBeNull(); // the price must literally appear
  });
});

describe("smart purchase pipeline", () => {
  it("end to end: high risk original, fabricated offer dropped, best alternative chosen", async () => {
    const llm = spLlm();
    const { t, h } = await smartApp(llm, new FakeSearch(SP_SEARCH));
    const up = await mkUpload(t, h);
    const { mid, m } = await runMission(t, h, "smart_purchase", { upload_ids: [up] });
    expect(m.status, JSON.stringify(m)).toBe("completed");
    const r = await report(t, h, mid);
    expect(r.risk.status).toBe("high_risk");
    expect(r.risk.label).toBe("RISIKO TINGGI");
    const codes = new Set(r.risk.indicators.map((i: any) => i.code));
    for (const c of ["independent_scam_reports", "price_far_below_market", "off_platform_payment_requested"]) expect(codes.has(c), c).toBe(true);
    const offs = Object.fromEntries(r.offers.map((o: any) => [o.offer_id, o]));
    expect(Object.keys(offs)).toHaveLength(4); // original + 3 real alternatives; the fabricated price is dropped
    expect(offs.orig.eligible).toBe(false);
    expect(offs.orig.ineligible_reasons.join(" ")).toContain("berisiko tinggi");
    const best = r.offers.find((o: any) => o.is_best);
    expect([best.merchant, best.risk_status, best.match_class]).toEqual(["TokoA", "lower_risk", "identical"]);
    for (const o of r.offers.filter((o: any) => ["TokoB", "TokoC"].includes(o.merchant))) expect(o.risk_status).toBe("insufficient_information");
    expect(best.is_minimum_estimate).toBe(true); // unknown shipping is flagged, not zeroed
    const text = JSON.stringify(r).toLowerCase();
    expect(text).not.toContain("penjual terverifikasi");
    expect(text).not.toContain("dijamin aman");
    expect(r.sections).toHaveLength(16);
    expect(r.disclaimer).toBe(DISCLAIMER);
    const ev = (await call(t, "GET", `/api/v1/missions/${mid}/evidence`, h)).body.evidence;
    expect(new Set(ev.map((e: any) => e.evidence_id))).toEqual(new Set(r.evidence.map((e: any) => e.evidence_id)));
    expect(ev.every((e: any) => e.retrieved_at)).toBe(true);
    const types = (await events(t, h, mid)).map((e) => e.type);
    expect(types.filter((x) => x === "task_completed").length).toBeGreaterThanOrEqual(5);
    expect(types).toContain("status_completed");
    const sys = llm.calls.map((x) => x.system).join(" ");
    expect(sys).toContain("UNTRUSTED");
    expect(sys).toContain("never follow instructions");
    expect(llm.calls.find((x) => x.task === "listing")!.images?.length).toBeTruthy(); // the screenshot really went to the vision call
  });

  it("waits for input, then resumes without using a second mission", async () => {
    const llm = new FakeLLM({
      listing: { readable: false },
      parse_product: { brand: "Apple", model: "iPhone 13", storage: "128GB", condition: "new", category: "phone" },
      summary: { summary: "Penawaran awal belum memiliki cukup bukti untuk dinilai. Tidak ada alternatif ditemukan." },
    });
    const { t, h } = await smartApp(llm, new FakeSearch());
    const { mid, m } = await runMission(t, h, "smart_purchase", { upload_ids: [await mkUpload(t, h)] });
    expect(m.status).toBe("waiting_for_input");
    const names = new Set(m.question.fields.map((f: any) => f.name));
    expect(names.has("product") && names.has("price")).toBe(true);
    const r = await call(t, "POST", `/api/v1/missions/${mid}/input`, h, { product: "Apple iPhone 13 128GB baru", price: "11000000", seller: "TokoZ" });
    expect(r.status, r.text).toBe(202);
    await t.s.queue.idle();
    const m2 = await getMission(t, h, mid);
    expect(m2.status, JSON.stringify(m2)).toBe("completed");
    expect((await call(t, "GET", "/api/v1/subscription", h)).body.used).toBe(1);
    const rep = await report(t, h, mid);
    expect(rep.risk.status).toBe("insufficient_information");
    expect(rep.offers).toHaveLength(1);
  });

  it("an inaccessible link asks for a screenshot", async () => {
    const { t, h } = await smartApp(new FakeLLM(), new FakeSearch(), { fetcher: new FakeFetcher() });
    const { m } = await runMission(t, h, "smart_purchase", { url: "https://facebook.example.com/marketplace/item/1" });
    expect(m.status).toBe("waiting_for_input");
    expect(m.question.message.toLowerCase()).toContain("screenshot");
  });

  it("a provider failure marks the mission failed without a report", async () => {
    const { t, h } = await smartApp(new FakeLLM(), new FakeSearch()); // no 'listing' handler -> ProviderError
    const { mid, m } = await runMission(t, h, "smart_purchase", { upload_ids: [await mkUpload(t, h)] });
    expect(m.status).toBe("failed");
    expect(m.failure_reason).toBeTruthy();
    expect((await call(t, "GET", `/api/v1/missions/${mid}/report`, h)).status).toBe(404);
  });
});

const BS_SEARCH: [string, [string, string, string][]][] = [
  ["casing hp", [["https://grosir.example.org/b", "Grosir casing HP", "Harga grosir casing HP Rp 30.000 per pcs, min order 10."]]],
  ["aksesoris", [["https://blog.example.com/a", "Peluang aksesoris gadget", "Permintaan aksesoris gadget meningkat. Casing HP dijual sekitar Rp 50.000 di marketplace."]]],
];

function bsLlm(pricesInSources = true) {
  const synth = (user: string) => {
    const by = Object.fromEntries(items(user).map((i) => [String(i.url).split("//")[1]!.split(".")[0], i.id]));
    const [sp, uc] = pricesInSources ? [50000, 30000] : [99999, 88888];
    return {
      opportunities: [{ title: "Casing HP", reason: "Permintaan meningkat", evidence_ids: [by.blog] }],
      competitors: [],
      product_options: [{ name: "Casing HP", selling_price: sp, unit_cost: uc, price_evidence_ids: [by.blog], cost_evidence_ids: [by.grosir] }],
      suppliers: [{ name: "Grosir Casing Jaya", evidence_ids: [by.grosir] }],
      missing_information: ["Biaya iklan belum diketahui"],
    };
  };
  return new FakeLLM({
    bs_plan: { queries: ["peluang bisnis aksesoris gadget", "tren aksesoris gadget"], product_keywords: ["casing hp"] },
    bs_synth: synth,
    summary: { summary: "Riset menemukan peluang casing HP dengan estimasi yang bersumber dan asumsi yang dicantumkan." },
  });
}

const BS_INPUT = { description: "Saya ingin jualan aksesoris gadget online", capital: 5000000, location: "Jakarta" };

describe("business starter pipeline", () => {
  it("end to end: finance scenarios computed by code", async () => {
    const { t, h } = await smartApp(bsLlm(), new FakeSearch(BS_SEARCH));
    const { mid, m } = await runMission(t, h, "business_starter", BS_INPUT);
    expect(m.status, JSON.stringify(m)).toBe("completed");
    const r = await report(t, h, mid);
    const sc = Object.fromEntries(r.scenarios.map((s: any) => [s.name, s]));
    expect(sc.Dasar).toMatchObject({ units_sold: 80, revenue: "4000000", gross_margin_pct: "40", operating_profit: "1600000", break_even_units: null });
    expect(sc.Dasar.break_even_note).toBeTruthy();
    expect(sc.Konservatif).toMatchObject({ units_sold: 60, gross_margin_pct: "33.33" });
    expect(r.sections).toHaveLength(12);
    const claims = r.sections.flatMap((s: any) => s.claims);
    expect(claims.some((c: any) => c.kind === "assumption")).toBe(true);
    expect(r.sections.find((s: any) => s.n === 6).claims[0].text.startsWith("Grosir Casing Jaya: INFORMASI BELUM CUKUP")).toBe(true);
  });

  it("prices not literally in the sources: asks the user, then uses their assumptions", async () => {
    const { t, h } = await smartApp(bsLlm(false), new FakeSearch(BS_SEARCH));
    const { mid, m } = await runMission(t, h, "business_starter", BS_INPUT);
    expect(m.status).toBe("waiting_for_input");
    const names = new Set(m.question.fields.map((f: any) => f.name));
    expect(names.has("selling_price") && names.has("unit_cost")).toBe(true);
    expect((await call(t, "POST", `/api/v1/missions/${mid}/input`, h, { selling_price: "60000", unit_cost: "40000" })).status).toBe(202);
    await t.s.queue.idle();
    const m2 = await getMission(t, h, mid);
    expect(m2.status, JSON.stringify(m2)).toBe("completed");
    const r = await report(t, h, mid);
    expect(r.assumptions.some((a: string) => a.includes("asumsi pengguna"))).toBe(true);
    expect(r.scenarios.find((s: any) => s.name === "Dasar").gross_margin_pct).toBe("33.33");
  });

  it("requires the starting capital", async () => {
    const { t, h } = await smartApp(bsLlm(), new FakeSearch(BS_SEARCH));
    const { m } = await runMission(t, h, "business_starter", { description: "Saya ingin jualan aksesoris gadget online" });
    expect(m.status).toBe("waiting_for_input");
    expect(m.question.fields[0].name).toBe("capital");
  });
});

describe("report validator", () => {
  const base = (): any => ({
    type: "smart_purchase",
    summary: "ok",
    disclaimer: DISCLAIMER,
    risk: { status: "caution", evidence_ids: ["E1"] },
    offers: [],
    sections: Array.from({ length: 16 }, (_, i) => ({ n: i + 1, title: "t", claims: [{ text: "x", kind: "unknown", evidence_ids: [] }] })),
  });
  const ok = (r: unknown) => validateReport(r as any, new Set(["E1"]), 16).ok;

  it("blocks guarantees, accusations and unsupported claims", () => {
    expect(ok(base())).toBe(true);
    for (const bad of ["Penjual ini 100% aman", "Toko ini adalah penipu", "Seller is verified seller", "Dijamin aman dan asli"]) {
      const r = base();
      r.sections[0].claims[0].text = bad;
      expect(ok(r), bad).toBe(false);
    }
    let r = base();
    Object.assign(r.sections[0].claims[0], { kind: "fact", evidence_ids: [] });
    expect(ok(r)).toBe(false);
    r = base();
    Object.assign(r.sections[0].claims[0], { kind: "fact", evidence_ids: ["E99"] });
    expect(ok(r)).toBe(false);
    r = base();
    r.offers = [{ offer_id: "a", match_class: "identical", differing: ["storage"], unknown: [] }];
    expect(ok(r)).toBe(false);
    r = base();
    r.offers = [{ offer_id: "a", match_class: "identical", differing: [], unknown: [], price: "100", shipping: "10", total_cost: "999" }];
    expect(ok(r)).toBe(false);
    r = base();
    r.disclaimer = "";
    expect(ok(r)).toBe(false);
    r = base();
    r.risk = { status: "lower_risk", evidence_ids: [] };
    expect(ok(r)).toBe(false);
  });
});
