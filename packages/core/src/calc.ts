/** StockMind / Calculation Service. All money uses Decimal. Inputs are validated, never guessed. */
import { D, Decimal, type Num } from "./decimal.js";

function nonneg(name: string, x: Num): Decimal {
  const v = D(x);
  if (v.isNegative()) throw new RangeError(`${name} must be >= 0`);
  return v;
}

const sum = (pairs: [string, Num][]): Decimal => pairs.reduce((t, [n, v]) => t.plus(nonneg(n, v)), new Decimal(0));

export const procurementTotal = (unitCost: Num, quantity: Num): Decimal => nonneg("unit_cost", unitCost).times(nonneg("quantity", quantity));

export function landedCost(procurement: Num, o: { shipping?: Num; dutiesTaxes?: Num; other?: Num } = {}): Decimal {
  return sum([["procurement", procurement], ["shipping", o.shipping ?? 0], ["duties_taxes", o.dutiesTaxes ?? 0], ["other", o.other ?? 0]]);
}

export function startupCapital(initialInventory: Num, o: { setup?: Num; packaging?: Num; operatingReserve?: Num; other?: Num } = {}): Decimal {
  return sum([["initial_inventory", initialInventory], ["setup", o.setup ?? 0], ["packaging", o.packaging ?? 0],
    ["operating_reserve", o.operatingReserve ?? 0], ["other", o.other ?? 0]]);
}

export const unitContribution = (sellingPrice: Num, variableCostPerUnit: Num): Decimal =>
  nonneg("selling_price", sellingPrice).minus(nonneg("variable_cost_per_unit", variableCostPerUnit));

export const grossProfitPerUnit = (sellingPrice: Num, cogsPerUnit: Num): Decimal =>
  nonneg("selling_price", sellingPrice).minus(nonneg("cogs_per_unit", cogsPerUnit));

export function grossMarginPct(sellingPrice: Num, cogsPerUnit: Num): Decimal {
  const price = nonneg("selling_price", sellingPrice);
  if (price.isZero()) throw new RangeError("selling_price must be > 0");
  return grossProfitPerUnit(price, cogsPerUnit).div(price).times(100);
}

/** Fixed costs / contribution per unit, rounded UP to a whole unit. */
export function breakEvenUnits(fixedCosts: Num, contributionPerUnit: Num): number {
  const fixed = nonneg("fixed_costs", fixedCosts);
  const contrib = D(contributionPerUnit);
  if (contrib.lte(0)) throw new RangeError("contribution per unit must be > 0 to break even");
  return fixed.div(contrib).ceil().toNumber();
}

export const revenue = (sellingPrice: Num, unitsSold: Num): Decimal => nonneg("selling_price", sellingPrice).times(nonneg("units_sold", unitsSold));

/** Estimated operating profit. NOT net profit: taxes, fees and returns are only included if the caller put them in. */
export const operatingProfit = (revenueAmount: Num, variableCosts: Num, fixedCosts: Num): Decimal =>
  D(revenueAmount).minus(nonneg("variable_costs", variableCosts)).minus(nonneg("fixed_costs", fixedCosts));

export interface TotalCost {
  total: Decimal;
  is_minimum_estimate: boolean;
  unknown_components: string[];
}

/** Smart Purchase total cost. Unknown shipping/fees are NOT assumed to be zero: the result is flagged as a minimum estimate. */
export function totalEstimatedCost(price: Num, shipping: Num | null = null, fees: Num | null = null): TotalCost {
  let total = nonneg("price", price);
  const unknown: string[] = [];
  for (const [name, v] of [["shipping", shipping], ["fees", fees]] as const) {
    if (v === null || v === undefined) unknown.push(name);
    else total = total.plus(nonneg(name, v));
  }
  return { total, is_minimum_estimate: unknown.length > 0, unknown_components: unknown };
}

export interface Scenario {
  inputs: { selling_price: Decimal; cogs_per_unit: Decimal; variable_cost_per_unit: Decimal; fixed_costs: Decimal; units_sold: Decimal };
  gross_margin_pct: Decimal;
  revenue: Decimal;
  estimated_operating_profit: Decimal;
  break_even_units: number | null;
}

/** One reproducible scenario; its inputs are stored alongside the result. */
export function scenario(sellingPrice: Num, cogsPerUnit: Num, variableCostPerUnit: Num, fixedCosts: Num, unitsSold: Num): Scenario {
  const contrib = unitContribution(sellingPrice, variableCostPerUnit);
  const rev = revenue(sellingPrice, unitsSold);
  const varTotal = nonneg("variable_cost_per_unit", variableCostPerUnit).times(nonneg("units_sold", unitsSold));
  return {
    inputs: { selling_price: D(sellingPrice), cogs_per_unit: D(cogsPerUnit), variable_cost_per_unit: D(variableCostPerUnit),
      fixed_costs: D(fixedCosts), units_sold: D(unitsSold) },
    gross_margin_pct: grossMarginPct(sellingPrice, cogsPerUnit),
    revenue: rev,
    estimated_operating_profit: operatingProfit(rev, varTotal, fixedCosts),
    break_even_units: contrib.gt(0) ? breakEvenUnits(fixedCosts, contrib) : null,
  };
}
