import { describe, expect, it } from "vitest";
import { D, rankOffers, type Offer } from "../src/index.js";

const o = (id: string, p: { cls?: Offer["matchClass"]; risk?: Offer["riskStatus"]; cost?: number | null; cred?: number | null; safe?: number | null;
  after?: number | null; orig?: boolean; av?: Offer["availability"]; rep?: number | null } = {}): Offer => ({
  offerId: id, matchClass: p.cls ?? "identical", riskStatus: p.risk ?? "lower_risk", totalCost: p.cost === null ? null : D(p.cost ?? 10_000_000),
  availability: p.av ?? "unknown", credibility: p.cred === undefined ? 0.8 : p.cred, safety: p.safe === undefined ? 0.8 : p.safe,
  afterSales: p.after === undefined ? 0.5 : p.after, isOriginal: p.orig ?? false, reputation: p.rep ?? null,
});

describe("ranking", () => {
  it("a high-risk original is shown but not eligible", () => {
    const res = rankOffers([o("orig", { risk: "high_risk", cost: 6_000_000, orig: true }), o("a"), o("b", { cost: 11_000_000 })]);
    const row = res.ranked.find((r) => r.offer.offerId === "orig")!;
    expect(row.eligible).toBe(false);
    expect(row.reasons).toContain("high risk");
    expect(["a", "b"]).toContain(res.bestOverall!.offer.offerId);
  });
  it("cheapest is not automatically best", () => {
    const res = rankOffers([o("cheap", { risk: "caution", cost: 9_000_000, cred: 0.2, safe: 0.2, after: 0 }), o("solid", { cost: 10_000_000, cred: 0.9, safe: 0.9, after: 0.8 })]);
    expect(res.lowestPrice!.offer.offerId).toBe("cheap");
    expect(res.bestOverall!.offer.offerId).toBe("solid");
    expect(res.priceOfBestVsCheapest!.equals(1_000_000)).toBe(true);
  });
  it("no eligible offer gives no recommendation", () => {
    const res = rankOffers([o("x", { risk: "high_risk" }), o("y", { cls: "rejected" })]);
    expect(res.bestOverall).toBeNull();
    expect(res.note).toContain("No eligible");
  });
  it("equivalent only when no identical, or when allowed", () => {
    expect(rankOffers([o("eq", { cls: "equivalent" })]).bestOverall!.offer.offerId).toBe("eq");
    const pair = [o("eq", { cls: "equivalent" }), o("id", { cost: 12_000_000 })];
    expect(rankOffers(pair).ranked.find((r) => r.offer.offerId === "eq")!.eligible).toBe(false);
    expect(rankOffers(pair, true).ranked.find((r) => r.offer.offerId === "eq")!.eligible).toBe(true);
  });
  it("unknown sub-scores count as zero and are listed", () => {
    const r = rankOffers([o("u", { cred: null, safe: null })]).bestOverall!;
    expect(new Set(r.unknowns)).toEqual(new Set(["credibility", "safety", "reputation"]));
    expect(Math.abs(r.score - (0.25 * 1.0 + 0.15 * 1.0 + 0.1 * 0.5))).toBeLessThan(1e-9);
    expect(r.components.reputation).toBeNull();
    expect(r.components.match).toBe(1);
  });
  it("reputation breaks a tie but unknown never helps", () => {
    const res = rankOffers([o("u", { rep: null }), o("k", { rep: 0.9 })]);
    expect(res.bestOverall!.offer.offerId).toBe("k");
  });
});
