from decimal import Decimal as D
from ventra_core.ranking import Offer, rank_offers


def o(i, cls="identical", risk="lower_risk", cost=10_000_000, cred=0.8, safe=0.8, after=0.5, orig=False, av="unknown"):
    return Offer(i, cls, risk, D(cost) if cost is not None else None, av, cred, safe, after, orig)


def test_high_risk_original_is_shown_but_not_eligible():
    res = rank_offers([o("orig", risk="high_risk", cost=6_000_000, orig=True), o("a"), o("b", cost=11_000_000)])
    row = next(r for r in res["ranked"] if r.offer.offer_id == "orig")
    assert not row.eligible and "high risk" in row.reasons
    assert res["best_overall"].offer.offer_id in {"a", "b"}


def test_cheapest_is_not_automatically_best():
    cheap_risky = o("cheap", risk="caution", cost=9_000_000, cred=0.2, safe=0.2, after=0.0)
    solid = o("solid", cost=10_000_000, cred=0.9, safe=0.9, after=0.8)
    res = rank_offers([cheap_risky, solid])
    assert res["lowest_price"].offer.offer_id == "cheap"
    assert res["best_overall"].offer.offer_id == "solid"
    assert res["price_premium_of_best_vs_cheapest"] == D(1_000_000)


def test_no_eligible_offer_gives_no_recommendation():
    res = rank_offers([o("x", risk="high_risk"), o("y", cls="rejected")])
    assert res["best_overall"] is None and "No eligible" in res["note"]


def test_equivalent_used_only_when_no_identical_or_allowed():
    res = rank_offers([o("eq", cls="equivalent")])
    assert res["best_overall"].offer.offer_id == "eq"
    res2 = rank_offers([o("eq", cls="equivalent"), o("id", cost=12_000_000)])
    assert next(r for r in res2["ranked"] if r.offer.offer_id == "eq").eligible is False
    res3 = rank_offers([o("eq", cls="equivalent"), o("id", cost=12_000_000)], allow_equivalent=True)
    assert next(r for r in res3["ranked"] if r.offer.offer_id == "eq").eligible is True


def test_unknown_subscores_count_as_zero_and_are_listed():
    res = rank_offers([o("u", cred=None, safe=None)])
    r = res["best_overall"]
    assert set(r.unknowns) == {"credibility", "safety", "reputation"}
    assert abs(r.score - (0.25 * 1.0 + 0.15 * 1.0 + 0.10 * 0.5)) < 1e-9
    assert r.components["reputation"] is None and r.components["match"] == 1.0


def test_reputation_breaks_a_tie_but_unknown_never_helps():
    known = Offer("k", "identical", "lower_risk", D(10_000_000), "unknown", 0.8, 0.8, 0.5, False, 0.9)
    unknown = Offer("u", "identical", "lower_risk", D(10_000_000), "unknown", 0.8, 0.8, 0.5, False, None)
    res = rank_offers([unknown, known])
    assert res["best_overall"].offer.offer_id == "k"
