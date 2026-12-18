"""Risk gating. The LLM proposes indicators with cited evidence; THIS code decides the status.
Thresholds are defaults to be calibrated on the team's evaluation set; they are not validated."""
from dataclasses import dataclass, field
from decimal import Decimal
from statistics import median
from typing import Optional

LOWER_RISK, CAUTION, HIGH_RISK, INSUFFICIENT = "lower_risk", "caution", "high_risk", "insufficient_information"


@dataclass(frozen=True)
class Indicator:
    code: str
    polarity: str            # "negative" | "positive"
    severity: str            # "low" | "medium" | "high"
    evidence_ids: tuple = ()
    independent_sources: int = 0
    contradicted: bool = False   # credible contradicting evidence exists


@dataclass
class RiskResult:
    status: str
    reasons: list = field(default_factory=list)
    rule_trace: list = field(default_factory=list)


def price_vs_market(original_price, comparable_prices, fraction=Decimal("0.7"), min_comparables=3) -> str:
    """'negative' if far below the market median, 'ok', or 'unknown' with too few comparables."""
    prices = [Decimal(str(p)) for p in comparable_prices]
    if len(prices) < min_comparables:
        return "unknown"
    return "negative" if Decimal(str(original_price)) < Decimal(str(median(prices))) * fraction else "ok"


def classify(indicators, *, identity_resolved: bool, independent_sources: int,
             payment_protection_documented: Optional[bool], price_plausible: Optional[bool]) -> RiskResult:
    """payment_protection_documented / price_plausible: True, False, or None (= unknown).
    Positive indicators never raise the status on their own; they are reported, not counted."""
    neg = [i for i in indicators if i.polarity == "negative" and not i.contradicted]
    high = [i for i in neg if i.severity == "high"]
    med = [i for i in neg if i.severity == "medium"]
    trace = []

    # Rule 2 (checked first, because rule 1 only applies when no corroborated high indicator exists)
    corroborated_high = [i for i in high if i.independent_sources >= 2 and i.evidence_ids]
    if corroborated_high:
        trace.append("rule2: corroborated high-severity negative indicator")
        return RiskResult(HIGH_RISK, [i.code for i in corroborated_high], trace)
    med_evidence = {e for i in med for e in i.evidence_ids}
    if len(med) >= 3 and len(med_evidence) >= 2:
        trace.append("rule2: >=3 medium negative indicators with corroboration")
        return RiskResult(HIGH_RISK, [i.code for i in med], trace)

    # Rule 1
    if (not identity_resolved) or independent_sources < 2:
        trace.append("rule1: identity unresolved or fewer than 2 independent sources")
        return RiskResult(INSUFFICIENT, ["not enough independent evidence to assess"], trace)

    # Rule 3
    reasons = [i.code for i in high + med]
    if high or med:
        trace.append("rule3: medium/high negative indicator present")
        return RiskResult(CAUTION, reasons, trace)
    # several small warning signs together are a warning sign: never 'lower risk' with >=2 different low negatives
    low_codes = sorted({i.code for i in neg if i.severity == "low"})
    if len(low_codes) >= 2:
        trace.append("rule3: >=2 different low-severity negative indicators")
        return RiskResult(CAUTION, low_codes, trace)
    if payment_protection_documented is not True:
        trace.append("rule3: payment protection not documented")
        return RiskResult(CAUTION, ["payment protection not documented"], trace)
    if price_plausible is not True:
        trace.append("rule3: price plausibility unknown or implausible")
        return RiskResult(CAUTION, ["price plausibility not established"], trace)

    # Rule 4
    trace.append("rule4: identity resolved, >=2 consistent sources, no medium/high negatives, protected payment, plausible price")
    return RiskResult(LOWER_RISK, ["no serious indicators found in the sources checked"], trace)
