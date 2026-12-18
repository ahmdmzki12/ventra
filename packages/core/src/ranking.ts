/** Risk-Adjusted Best Deal: hard gates first, then a configurable weighted score.
 *  Weights are defaults to be calibrated; unknown sub-scores contribute 0 and are reported as unknowns. */
import type { Decimal } from "./decimal.js";
import type { MatchClass } from "./matching.js";
import type { RiskStatus } from "./risk.js";

// reputation = marketplace rating (corrected for review count), sales volume and store label (reviews.ts)
export const DEFAULT_WEIGHTS = { match: 0.25, credibility: 0.2, safety: 0.2, price: 0.15, after_sales: 0.1, reputation: 0.1 } as const;
export type Weights = Record<keyof typeof DEFAULT_WEIGHTS, number>;
export const MATCH_SCORE: Record<MatchClass, number> = { identical: 1.0, equivalent: 0.6, possible: 0.0, rejected: 0.0 };

export type Availability = "known_available" | "known_unavailable" | "unknown";
export interface Offer {
  offerId: string;
  matchClass: MatchClass;
  riskStatus: RiskStatus;
  totalCost: Decimal | null; // from calc.totalEstimatedCost()
  availability?: Availability;
  credibility?: number | null; // 0..1 or null = unknown
  safety?: number | null;
  afterSales?: number | null;
  isOriginal?: boolean;
  reputation?: number | null;
}

export type SubScore = "credibility" | "safety" | "after_sales" | "reputation";
export interface Ranked {
  offer: Offer;
  eligible: boolean;
  reasons: string[];
  score: number;
  unknowns: string[];
  components: Record<string, number | null>;
}
export interface RankResult {
  ranked: Ranked[];
  bestOverall: Ranked | null;
  lowestPrice: Ranked | null;
  safest: Ranked | null;
  priceOfBestVsCheapest?: Decimal | null;
  note?: string;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
/** First element with the highest key (like Python's max). */
function maxBy<T>(xs: T[], key: (x: T) => number): T {
  return xs.reduce((best, x) => (key(x) > key(best) ? x : best));
}

export function rankOffers(offers: Offer[], allowEquivalent = false, weights: Weights = DEFAULT_WEIGHTS): RankResult {
  const w = weights;
  const hasIdentical = offers.some((o) => o.matchClass === "identical" && o.riskStatus !== "high_risk");
  const allowed = new Set<MatchClass>(["identical", ...(allowEquivalent || !hasIdentical ? (["equivalent"] as const) : [])]);
  const rows: Ranked[] = [], ok: Ranked[] = [];
  for (const o of offers) {
    const r: Ranked = { offer: o, eligible: true, reasons: [], score: 0, unknowns: [], components: {} };
    if (!allowed.has(o.matchClass)) {
      r.eligible = false;
      r.reasons = [`match class '${o.matchClass}' not eligible`];
    }
    if (o.riskStatus === "high_risk") {
      r.eligible = false;
      r.reasons.push("high risk");
    }
    if (o.availability === "known_unavailable") {
      r.eligible = false;
      r.reasons.push("known unavailable");
    }
    rows.push(r);
    if (r.eligible) ok.push(r);
  }
  if (!ok.length) {
    return { ranked: rows, bestOverall: null, lowestPrice: null, safest: null, note: "No eligible offer found; do not present any offer as safe." };
  }
  const priced = ok.map((r) => r.offer.totalCost).filter((c): c is Decimal => c !== null);
  const minCost = priced.length ? priced.reduce((a, b) => (b.lt(a) ? b : a)) : null;
  for (const r of ok) {
    const o = r.offer;
    const subs: Record<SubScore, number | null> = { credibility: o.credibility ?? null, safety: o.safety ?? null, after_sales: o.afterSales ?? null, reputation: o.reputation ?? null };
    r.unknowns = (Object.keys(subs) as SubScore[]).filter((k) => subs[k] === null);
    const priceS = minCost !== null && o.totalCost !== null && !o.totalCost.isZero() ? minCost.div(o.totalCost).toNumber() : 0;
    if (o.totalCost === null) r.unknowns.push("price");
    r.score = w.match * MATCH_SCORE[o.matchClass] + w.credibility * (subs.credibility ?? 0) + w.safety * (subs.safety ?? 0) + w.price * priceS
      + w.after_sales * (subs.after_sales ?? 0) + (w.reputation ?? 0) * (subs.reputation ?? 0);
    r.components = { match: MATCH_SCORE[o.matchClass], price: round3(priceS),
      ...Object.fromEntries(Object.entries(subs).map(([k, v]) => [k, v === null ? null : round3(v)])) };
  }
  const best = maxBy(ok, (r) => r.score);
  const pricedOk = ok.filter((r) => r.offer.totalCost !== null);
  const cheapest = pricedOk.length ? pricedOk.reduce((a, b) => (b.offer.totalCost!.lt(a.offer.totalCost!) ? b : a)) : null;
  const safest = maxBy(ok, (r) => (r.offer.credibility ?? 0) + (r.offer.safety ?? 0));
  const premium = cheapest && best.offer.totalCost !== null ? best.offer.totalCost.minus(cheapest.offer.totalCost!) : null;
  const ranked = [...rows].sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.score - a.score);
  return { ranked, bestOverall: best, lowestPrice: cheapest, safest, priceOfBestVsCheapest: premium };
}
