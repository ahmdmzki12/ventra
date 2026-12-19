import { describe, expect, it } from "vitest";
import { CAUTION, HIGH_RISK, INSUFFICIENT, LOWER_RISK, classify, indicator, priceVsMarket, type Severity } from "../src/index.js";

const OK = { identityResolved: true, independentSources: 3, paymentProtectionDocumented: true, pricePlausible: true } as const;
const ind = (code: string, sev: Severity, pol: "negative" | "positive" = "negative", srcs = 2, ev = ["e1", "e2"], contradicted = false) =>
  indicator(code, pol, sev, ev, srcs, contradicted);

describe("risk.classify", () => {
  it("lower risk requires everything", () => expect(classify([ind("established_store_presence", "low", "positive")], OK).status).toBe(LOWER_RISK));
  it("unknown payment protection caps at caution", () => expect(classify([], { ...OK, paymentProtectionDocumented: null }).status).toBe(CAUTION));
  it("implausible or unknown price blocks lower risk", () => expect(classify([], { ...OK, pricePlausible: null }).status).toBe(CAUTION));
  it("corroborated high indicator is high risk", () => expect(classify([ind("independent_scam_reports", "high")], OK).status).toBe(HIGH_RISK));
  it("single-source high indicator is not enough for high risk", () =>
    expect(classify([ind("independent_scam_reports", "high", "negative", 1, ["e1"])], OK).status).toBe(CAUTION));
  it("contradicted indicator is ignored", () =>
    expect(classify([ind("independent_scam_reports", "high", "negative", 2, ["e1", "e2"], true)], OK).status).toBe(LOWER_RISK));
  it("three medium with corroboration is high risk", () => {
    const meds = [ind("a", "medium", "negative", 2, ["e1"]), ind("b", "medium", "negative", 2, ["e2"]), ind("c", "medium", "negative", 2, ["e3"])];
    expect(classify(meds, OK).status).toBe(HIGH_RISK);
  });
  it("off-platform payment is never lower risk", () =>
    expect(classify([ind("off_platform_payment_requested", "medium", "negative", 1, ["e1"])], OK).status).toBe(CAUTION));
  it("insufficient when identity unresolved or few sources", () => {
    expect(classify([], { ...OK, identityResolved: false }).status).toBe(INSUFFICIENT);
    expect(classify([], { ...OK, independentSources: 1 }).status).toBe(INSUFFICIENT);
  });
  it("high indicator beats insufficient", () => {
    const r = classify([ind("independent_scam_reports", "high")], { identityResolved: false, independentSources: 1, paymentProtectionDocumented: null, pricePlausible: null });
    expect(r.status).toBe(HIGH_RISK);
  });
  it("price vs market needs three comparables", () => {
    expect(priceVsMarket(5_000_000, [10_000_000, 10_500_000])).toBe("unknown");
    expect(priceVsMarket(5_000_000, [10_000_000, 10_500_000, 9_800_000])).toBe("negative");
    expect(priceVsMarket(9_500_000, [10_000_000, 10_500_000, 9_800_000])).toBe("ok");
  });
});
