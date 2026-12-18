import { describe, expect, it } from "vitest";
import { CAUTION, LOWER_RISK, analyzeReviews, bayesRating, classify, indicator, reputationScore, storeAgeMonths, storeLabelTier } from "../src/index.js";

const codes = (o: Parameters<typeof analyzeReviews>[0]) => new Set(analyzeReviews(o).map((f) => f.code));

describe("reviews", () => {
  it("bayes rating pulls few reviews towards the prior", () => {
    expect(bayesRating(null, 10)).toBeNull();
    const few = bayesRating(5.0, 2)!, many = bayesRating(5.0, 2000)!;
    expect(few < 4.2 && 4.2 < many && many > 4.95).toBe(true);
    expect(bayesRating(5.0, null)).toBe(bayesRating(5.0, 1)); // unknown count = almost no reviews
  });
  it("unknown reputation is null and never good", () => {
    expect(reputationScore()).toBeNull();
    expect(reputationScore({ rating: 5.0, ratingCount: 3 })!).toBeLessThan(reputationScore({ rating: 4.8, ratingCount: 5000 })!);
    const s = reputationScore({ rating: 4.9, ratingCount: 1200, sold: 10000, label: "Official Store" })!;
    expect(s >= 0 && s <= 1).toBe(true);
  });
  it("label tiers", () => {
    expect(storeLabelTier("Official Store")[1]).toBe("official");
    expect(storeLabelTier("LazMall")[1]).toBe("official");
    expect(storeLabelTier("Star+")[1]).toBe("high");
    expect(storeLabelTier("Power Merchant")[1]).toBe("mid");
    expect(storeLabelTier("Toko Biasa")[1]).toBe("other");
    expect(storeLabelTier(null)).toEqual([null, null]);
  });
  it("every review finding", () => {
    expect(codes({ rating: 5.0, reviewCount: 4 })).toContain("few_reviews_high_rating");
    expect(codes({ rating: 3.6, reviewCount: 80 })).toContain("low_rating");
    expect(codes({ rating: 4.8, reviewCount: 900 })).toContain("strong_review_volume");
    expect(codes({ reviewCount: 500, sold: 100 })).toContain("reviews_exceed_sales");
    const dup = [...Array(4).fill({ text: "Barang bagus", stars: "5" }), { text: "Pengiriman agak lama tapi sesuai deskripsi", stars: "4" }];
    expect(codes({ reviews: dup })).toContain("duplicate_reviews");
    const short = ["mantap", "ok", "bagus gan", "top", "sip"].map((text) => ({ text, stars: "5" }));
    expect(codes({ reviews: short })).toContain("generic_short_reviews");
    expect(codes({ label: "Official Store" })).toContain("official_store_label");
    expect(analyzeReviews({ rating: 5.0, reviewCount: 4, label: "Mall", reviews: dup }).every((f) => f.severity === "low")).toBe(true);
  });
  it("store-level findings", () => {
    expect(codes({ storeRating: 4.2, storeRatingCount: 300 })).toContain("store_rating_low");
    expect(codes({ storeRating: 4.2, storeRatingCount: 5 })).not.toContain("store_rating_low"); // too few ratings to judge
    expect(codes({ storeRating: 4.9, storeRatingCount: 2000 })).toContain("strong_store_rating");
    expect(codes({ storeAge: 1, storeSold: 5000 })).toContain("new_store_high_volume");
    expect(codes({ storeAge: 1 })).toContain("new_store");
    expect(codes({ storeAge: 36 })).toContain("long_store_history");
  });
  it("store age parsing", () => {
    expect(storeAgeMonths("Bergabung 2 tahun lalu")).toBe(24);
    expect(storeAgeMonths("5 bulan")).toBe(5);
    expect(storeAgeMonths("Joined 3 weeks ago")).toBe(0);
    expect(storeAgeMonths("Bergabung sejak 2019", 2026)).toBe(84);
    expect(storeAgeMonths("")).toBeNull();
    expect(storeAgeMonths("baru saja")).toBeNull();
  });
  it("low signals alone do not raise, but add up to caution", () => {
    const ok = { identityResolved: true, independentSources: 3, paymentProtectionDocumented: true, pricePlausible: true };
    const one = [indicator("new_store", "negative", "low", ["E1"], 1)];
    expect(classify(one, ok).status).toBe(LOWER_RISK);
    const r = classify([...one, indicator("few_reviews_high_rating", "negative", "low", ["E1"], 1)], ok);
    expect(r.status).toBe(CAUTION);
    expect(new Set(r.reasons)).toEqual(new Set(["new_store", "few_reviews_high_rating"]));
    expect(classify([...one, indicator("new_store", "negative", "low", ["E2"], 1)], ok).status).toBe(LOWER_RISK); // same sign counted once
    const positives = ["official_store_label", "strong_store_rating", "long_store_history"].map((c) => indicator(c, "positive", "low", ["E1"], 1));
    expect(classify(positives, { ...ok, paymentProtectionDocumented: null }).status).toBe(CAUTION); // badges never lift the status
  });
});
