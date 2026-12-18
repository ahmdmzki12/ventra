"""Risk-Adjusted Best Deal: hard gates first, then a configurable weighted score.
Weights are defaults to be calibrated; unknown sub-scores contribute 0 and are reported as unknowns."""
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Optional

# reputation = marketplace rating (corrected for review count), sales volume and store label (ventra_core.reviews)
DEFAULT_WEIGHTS = {"match": 0.25, "credibility": 0.20, "safety": 0.20, "price": 0.15, "after_sales": 0.10, "reputation": 0.10}
MATCH_SCORE = {"identical": 1.0, "equivalent": 0.6, "possible": 0.0, "rejected": 0.0}


@dataclass
class Offer:
    offer_id: str
    match_class: str                       # identical | equivalent | possible | rejected
    risk_status: str                       # lower_risk | caution | high_risk | insufficient_information
    total_cost: Optional[Decimal]          # from calc.total_estimated_cost()
    availability: str = "unknown"          # known_available | known_unavailable | unknown
    credibility: Optional[float] = None    # 0..1 or None = unknown
    safety: Optional[float] = None
    after_sales: Optional[float] = None
    is_original: bool = False
    reputation: Optional[float] = None     # 0..1 or None = unknown


@dataclass
class Ranked:
    offer: Offer
    eligible: bool
    reasons: list = field(default_factory=list)
    score: float = 0.0
    unknowns: list = field(default_factory=list)
    components: dict = field(default_factory=dict)


def rank_offers(offers, allow_equivalent=False, weights=None) -> dict:
    w = weights or DEFAULT_WEIGHTS
    has_identical = any(o.match_class == "identical" and o.risk_status != "high_risk" for o in offers)
    allowed = {"identical"} | ({"equivalent"} if (allow_equivalent or not has_identical) else set())
    rows, ok = [], []
    for o in offers:
        r = Ranked(o, True)
        if o.match_class not in allowed:
            r.eligible, r.reasons = False, [f"match class '{o.match_class}' not eligible"]
        if o.risk_status == "high_risk":
            r.eligible = False
            r.reasons.append("high risk")
        if o.availability == "known_unavailable":
            r.eligible = False
            r.reasons.append("known unavailable")
        rows.append(r)
        if r.eligible:
            ok.append(r)
    if not ok:
        return {"ranked": rows, "best_overall": None, "lowest_price": None, "safest": None,
                "note": "No eligible offer found; do not present any offer as safe."}
    priced = [r.offer.total_cost for r in ok if r.offer.total_cost is not None]
    min_cost = min(priced) if priced else None
    for r in ok:
        o = r.offer
        subs = {"credibility": o.credibility, "safety": o.safety, "after_sales": o.after_sales, "reputation": o.reputation}
        r.unknowns = [k for k, v in subs.items() if v is None]
        price_s = float(min_cost / o.total_cost) if (min_cost is not None and o.total_cost) else 0.0
        if o.total_cost is None:
            r.unknowns.append("price")
        r.score = (w["match"] * MATCH_SCORE[o.match_class] + w["credibility"] * (o.credibility or 0.0)
                   + w["safety"] * (o.safety or 0.0) + w["price"] * price_s + w["after_sales"] * (o.after_sales or 0.0)
                   + w.get("reputation", 0.0) * (o.reputation or 0.0))
        r.components = {"match": MATCH_SCORE[o.match_class], "price": round(price_s, 3), **{k: (None if v is None else round(v, 3)) for k, v in subs.items()}}
    best = max(ok, key=lambda r: r.score)
    cheapest = min((r for r in ok if r.offer.total_cost is not None), key=lambda r: r.offer.total_cost, default=None)
    safest = max(ok, key=lambda r: (r.offer.credibility or 0.0) + (r.offer.safety or 0.0))
    premium = None
    if cheapest and best.offer.total_cost is not None:
        premium = best.offer.total_cost - cheapest.offer.total_cost
    return {"ranked": sorted(rows, key=lambda r: (-r.eligible, -r.score)),
            "best_overall": best, "lowest_price": cheapest, "safest": safest,
            "price_premium_of_best_vs_cheapest": premium}
