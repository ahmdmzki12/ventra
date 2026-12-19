import { describe, expect, it } from "vitest";
import { D, compareOffers, type CompareOffer, type CompareRow } from "../src/index.js";

const ORIG: CompareOffer = { total_cost: D(1_000_000), risk_status: "caution", reputation: 0.7, rating: 4.8, rating_count: 50, sold: 100,
  label_tier: 0.6, warranty_return: false, verified: true };
const cand = (name: string, cost: number, kw: Partial<CompareOffer> = {}): CompareOffer => ({
  merchant: name, url: `https://${name}.example/p`, total_cost: D(cost), match_class: "identical", risk_status: "caution",
  reputation: 0.7, verified: true, price_in_source: true, availability: "unknown", evidence_ids: ["E2"], ...kw,
});
const names = (rows: CompareRow[]) => rows.map((r) => r.merchant);

describe("compareOffers", () => {
  it("cheaper with comparable reputation is listed with its saving", () => {
    const res = compareOffers(ORIG, [cand("a", 920_000), cand("b", 950_000)]);
    expect(names(res.cheaper)).toEqual(["a", "b"]); // biggest saving first
    const a = res.cheaper[0]!;
    expect(a.diff_rp.equals(-80_000)).toBe(true);
    expect(a.diff_pct).toBe(-8);
    expect(a.advantages[0]).toBe("Lebih hemat Rp 80.000");
  });
  it("cheaper but much worse reputation is not cheaper", () => {
    const res = compareOffers(ORIG, [cand("bad", 900_000, { reputation: 0.4 })]);
    expect(res.cheaper).toEqual([]);
    expect(res.excluded[0]!.merchant).toBe("bad");
  });
  it("unknown reputation is allowed with a note", () =>
    expect(compareOffers(ORIG, [cand("u", 900_000, { reputation: null })]).cheaper[0]!.notes).toEqual(["reputasi belum dapat dibandingkan"]));
  it("far below the market median is excluded", () => {
    const res = compareOffers(ORIG, [cand("m1", 1_050_000), cand("m2", 1_100_000), cand("m3", 1_000_500), cand("cheap", 500_000)]);
    const ex = Object.fromEntries(res.excluded.map((e) => [e.merchant, e.reason]));
    expect(ex.cheap).toContain("di bawah pasar");
    expect(names(res.cheaper)).not.toContain("cheap");
  });
  it("premium needs two verified advantages", () => {
    const one = cand("one", 1_100_000, { label_tier: 1.0, label_text: "Official Store" });
    const two = cand("two", 1_120_000, { label_tier: 1.0, label_text: "Official Store", sold: 5000 });
    const res = compareOffers(ORIG, [one, two]);
    expect(names(res.premium)).toEqual(["two"]);
    expect(res.premium[0]!.advantages).toHaveLength(2);
    expect(res.premium[0]!.you_get?.length).toBeGreaterThan(0);
  });
  it("premium above the limit is not premium", () => {
    const c = cand("dear", 1_400_000, { label_tier: 1.0, sold: 5000, warranty_return: true });
    expect(compareOffers(ORIG, [c]).premium).toEqual([]);
    expect(names(compareOffers(ORIG, [c], { maxPremiumPct: 50 }).premium)).toEqual(["dear"]);
  });
  it("unverified signals never count", () =>
    expect(compareOffers(ORIG, [cand("shot", 1_100_000, { label_tier: 1.0, sold: 5000, warranty_return: true, verified: false })]).premium).toEqual([]));
  it("high risk, rejected, unavailable and unpriced never appear", () => {
    const cs = [cand("hr", 800_000, { risk_status: "high_risk" }), cand("rej", 800_000, { match_class: "rejected" }),
      cand("eq", 800_000, { match_class: "equivalent" }), cand("gone", 800_000, { availability: "known_unavailable" }),
      cand("noprice", 800_000, { price_in_source: false })];
    const res = compareOffers(ORIG, cs);
    expect(res.cheaper).toEqual([]);
    expect(res.premium).toEqual([]);
    expect(res.excluded).toHaveLength(5);
    expect(names(compareOffers(ORIG, cs, { allowEquivalent: true }).cheaper)).toEqual(["eq"]);
  });
  it("no candidates gives empty lists and an honest note", () => {
    const res = compareOffers(ORIG, []);
    expect(res.cheaper.length + res.premium.length).toBe(0);
    expect(res.notes.length).toBeGreaterThan(0);
    expect(compareOffers({ ...ORIG, total_cost: null }, [cand("a", 1)]).notes.length).toBeGreaterThan(0);
  });
  it("a caution seller is not offered when the original is not caution", () => {
    const orig: CompareOffer = { total_cost: D(18_140_000), risk_status: "insufficient_information", reputation: null, verified: true };
    const c: CompareOffer = { merchant: "Digimap", total_cost: D(15_999_000), match_class: "identical", risk_status: "caution", price_in_source: true, availability: "unknown", reputation: null };
    const res = compareOffers(orig, [c]);
    expect(res.cheaper).toEqual([]);
    expect(res.excluded[0]!.reason).toBe("penjualnya berstatus Waspada");
    expect(compareOffers({ ...orig, risk_status: "caution" }, [c]).cheaper.length).toBe(1); // same status: still comparable
  });
  it("caution only for missing proof does not drop the store", () => {
    const orig: CompareOffer = { total_cost: D(18_140_000), risk_status: "insufficient_information", reputation: null, verified: true };
    const c: CompareOffer = { merchant: "Digimap", total_cost: D(15_999_000), match_class: "identical", risk_status: "caution", price_in_source: true,
      availability: "unknown", reputation: null, warning_signs: false };
    const res = compareOffers(orig, [c]);
    expect(res.cheaper.length).toBe(1);
    expect(res.excluded).toEqual([]);
    expect(res.cheaper[0]!.drawbacks).toContain("Penjual belum dapat dinilai sepenuhnya dari sumber publik");
  });
});
