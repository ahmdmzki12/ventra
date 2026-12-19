import { describe, expect, it } from "vitest";
import { D, calc } from "../src/index.js";

describe("calc (StockMind)", () => {
  it("break-even rounds up", () => {
    expect(calc.breakEvenUnits(1000, 30)).toBe(34); // 33.33 -> 34
    expect(calc.breakEvenUnits(900, 30)).toBe(30); // exact stays exact
  });
  it("break-even requires a positive contribution", () => expect(() => calc.breakEvenUnits(1000, 0)).toThrow());
  it("margin is gross, not net", () => {
    expect(calc.grossMarginPct(100, 60).equals(40)).toBe(true);
    expect(() => calc.grossMarginPct(0, 0)).toThrow();
  });
  it("procurement, landed cost, startup capital", () => {
    const p = calc.procurementTotal(25000, 100);
    expect(p.equals(2_500_000)).toBe(true);
    expect(calc.landedCost(p, { shipping: 150000, other: 50000 }).equals(2_700_000)).toBe(true);
    expect(calc.startupCapital(2500000, { setup: 500000, packaging: 100000, operatingReserve: 400000 }).equals(3_500_000)).toBe(true);
  });
  it("rejects negative inputs", () => expect(() => calc.procurementTotal(-1, 5)).toThrow());
  it("unknown shipping is flagged, not zeroed", () => {
    const r = calc.totalEstimatedCost(1_000_000, null);
    expect(r.total.equals(1_000_000) && r.is_minimum_estimate).toBe(true);
    expect(r.unknown_components).toEqual(["shipping", "fees"]);
    const r2 = calc.totalEstimatedCost(1_000_000, 20000, 0);
    expect(r2.total.equals(1_020_000)).toBe(true);
    expect(r2.is_minimum_estimate).toBe(false);
  });
  it("scenario is reproducible and keeps its inputs", () => {
    const s = calc.scenario(100000, 60000, 65000, 700000, 40);
    expect(s.gross_margin_pct.equals(40)).toBe(true);
    expect(s.revenue.equals(4_000_000)).toBe(true);
    expect(s.estimated_operating_profit.equals(D(4_000_000).minus(2_600_000).minus(700_000))).toBe(true);
    expect(s.break_even_units).toBe(20); // 700000 / 35000
    expect(s.inputs.units_sold.equals(40)).toBe(true);
  });
});
