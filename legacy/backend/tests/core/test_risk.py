from decimal import Decimal as D
from ventra_core.risk import Indicator, classify, price_vs_market, HIGH_RISK, CAUTION, LOWER_RISK, INSUFFICIENT

OK = dict(identity_resolved=True, independent_sources=3, payment_protection_documented=True, price_plausible=True)


def ind(code, sev, pol="negative", srcs=2, ev=("e1", "e2"), contradicted=False):
    return Indicator(code, pol, sev, ev, srcs, contradicted)


def test_lower_risk_requires_everything():
    r = classify([ind("established_store_presence", "low", "positive")], **OK)
    assert r.status == LOWER_RISK


def test_unknown_payment_protection_caps_at_caution():
    r = classify([], **{**OK, "payment_protection_documented": None})
    assert r.status == CAUTION


def test_implausible_or_unknown_price_blocks_lower_risk():
    assert classify([], **{**OK, "price_plausible": None}).status == CAUTION


def test_corroborated_high_indicator_is_high_risk():
    assert classify([ind("independent_scam_reports", "high")], **OK).status == HIGH_RISK


def test_single_source_high_indicator_is_not_enough_for_high_risk():
    r = classify([ind("independent_scam_reports", "high", srcs=1, ev=("e1",))], **OK)
    assert r.status == CAUTION


def test_contradicted_indicator_is_ignored():
    r = classify([ind("independent_scam_reports", "high", contradicted=True)], **OK)
    assert r.status == LOWER_RISK


def test_three_medium_with_corroboration_is_high_risk():
    meds = [ind("a", "medium", ev=("e1",)), ind("b", "medium", ev=("e2",)), ind("c", "medium", ev=("e3",))]
    assert classify(meds, **OK).status == HIGH_RISK


def test_off_platform_payment_never_lower_risk():
    assert classify([ind("off_platform_payment_requested", "medium", srcs=1, ev=("e1",))], **OK).status == CAUTION


def test_insufficient_when_identity_unresolved_or_few_sources():
    assert classify([], **{**OK, "identity_resolved": False}).status == INSUFFICIENT
    assert classify([], **{**OK, "independent_sources": 1}).status == INSUFFICIENT


def test_high_indicator_beats_insufficient():
    r = classify([ind("independent_scam_reports", "high")], identity_resolved=False, independent_sources=1,
                 payment_protection_documented=None, price_plausible=None)
    assert r.status == HIGH_RISK


def test_price_vs_market_needs_three_comparables():
    assert price_vs_market(D(5000000), [D(10000000), D(10500000)]) == "unknown"
    assert price_vs_market(D(5000000), [D(10000000), D(10500000), D(9800000)]) == "negative"
    assert price_vs_market(D(9500000), [D(10000000), D(10500000), D(9800000)]) == "ok"
