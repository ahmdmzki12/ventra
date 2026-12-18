/** Risk gating. The LLM proposes indicators with cited evidence; THIS code decides the status.
 *  Thresholds are defaults to be calibrated on the team's evaluation set; they are not validated. */
import { D, medianDec, type Num } from "./decimal.js";

export const LOWER_RISK = "lower_risk", CAUTION = "caution", HIGH_RISK = "high_risk", INSUFFICIENT = "insufficient_information";
export type RiskStatus = typeof LOWER_RISK | typeof CAUTION | typeof HIGH_RISK | typeof INSUFFICIENT;
export type Polarity = "negative" | "positive";
export type Severity = "low" | "medium" | "high";

export interface Indicator {
  code: string;
  polarity: Polarity;
  severity: Severity;
  evidenceIds: readonly string[];
  independentSources: number;
  /** credible contradicting evidence exists */
  contradicted?: boolean;
}

export const indicator = (code: string, polarity: Polarity, severity: Severity, evidenceIds: readonly string[] = [], independentSources = 0,
  contradicted = false): Indicator => ({ code, polarity, severity, evidenceIds, independentSources, contradicted });

export interface RiskResult {
  status: RiskStatus;
  reasons: string[];
  ruleTrace: string[];
}

/** 'negative' if far below the market median, 'ok', or 'unknown' with too few comparables. */
export function priceVsMarket(originalPrice: Num, comparablePrices: Num[], fraction: Num = "0.7", minComparables = 3): "negative" | "ok" | "unknown" {
  if (comparablePrices.length < minComparables) return "unknown";
  return D(originalPrice).lt(medianDec(comparablePrices).times(D(fraction))) ? "negative" : "ok";
}

export interface ClassifyInput {
  identityResolved: boolean;
  independentSources: number;
  /** true, false, or null (= unknown) */
  paymentProtectionDocumented: boolean | null;
  pricePlausible: boolean | null;
}

/** Positive indicators never raise the status on their own; they are reported, not counted. */
export function classify(indicators: readonly Indicator[], o: ClassifyInput): RiskResult {
  const neg = indicators.filter((i) => i.polarity === "negative" && !i.contradicted);
  const high = neg.filter((i) => i.severity === "high");
  const med = neg.filter((i) => i.severity === "medium");
  const trace: string[] = [];

  // Rule 2 (checked first, because rule 1 only applies when no corroborated high indicator exists)
  const corroboratedHigh = high.filter((i) => i.independentSources >= 2 && i.evidenceIds.length > 0);
  if (corroboratedHigh.length) {
    trace.push("rule2: corroborated high-severity negative indicator");
    return { status: HIGH_RISK, reasons: corroboratedHigh.map((i) => i.code), ruleTrace: trace };
  }
  const medEvidence = new Set(med.flatMap((i) => i.evidenceIds));
  if (med.length >= 3 && medEvidence.size >= 2) {
    trace.push("rule2: >=3 medium negative indicators with corroboration");
    return { status: HIGH_RISK, reasons: med.map((i) => i.code), ruleTrace: trace };
  }

  // Rule 1
  if (!o.identityResolved || o.independentSources < 2) {
    trace.push("rule1: identity unresolved or fewer than 2 independent sources");
    return { status: INSUFFICIENT, reasons: ["not enough independent evidence to assess"], ruleTrace: trace };
  }

  // Rule 3
  if (high.length || med.length) {
    trace.push("rule3: medium/high negative indicator present");
    return { status: CAUTION, reasons: [...high, ...med].map((i) => i.code), ruleTrace: trace };
  }
  // several small warning signs together are a warning sign: never 'lower risk' with >=2 different low negatives
  const lowCodes = [...new Set(neg.filter((i) => i.severity === "low").map((i) => i.code))].sort();
  if (lowCodes.length >= 2) {
    trace.push("rule3: >=2 different low-severity negative indicators");
    return { status: CAUTION, reasons: lowCodes, ruleTrace: trace };
  }
  if (o.paymentProtectionDocumented !== true) {
    trace.push("rule3: payment protection not documented");
    return { status: CAUTION, reasons: ["payment protection not documented"], ruleTrace: trace };
  }
  if (o.pricePlausible !== true) {
    trace.push("rule3: price plausibility unknown or implausible");
    return { status: CAUTION, reasons: ["price plausibility not established"], ruleTrace: trace };
  }

  // Rule 4
  trace.push("rule4: identity resolved, >=2 consistent sources, no medium/high negatives, protected payment, plausible price");
  return { status: LOWER_RISK, reasons: ["no serious indicators found in the sources checked"], ruleTrace: trace };
}
