from decimal import Decimal as D

from ventra_core.compare import compare_offers

ORIG = {"total_cost": D(1_000_000), "risk_status": "caution", "reputation": 0.7, "rating": 4.8, "rating_count": 50, "sold": 100,
        "label_tier": 0.6, "warranty_return": False, "verified": True}


def cand(name, cost, **kw):
    c = {"merchant": name, "url": f"https://{name}.example/p", "total_cost": D(cost), "match_class": "identical", "risk_status": "caution",
         "reputation": 0.7, "verified": True, "price_in_source": True, "availability": "unknown", "evidence_ids": ["E2"]}
    c.update(kw)
    return c


def names(rows):
    return [r["merchant"] for r in rows]


def test_cheaper_with_comparable_reputation_is_listed_with_saving():
    res = compare_offers(ORIG, [cand("a", 920_000), cand("b", 950_000)])
    assert names(res["cheaper"]) == ["a", "b"]                    # biggest saving first
    a = res["cheaper"][0]
    assert a["diff_rp"] == D(-80_000) and a["diff_pct"] == -8.0 and a["advantages"][0] == "Lebih hemat Rp 80.000"


def test_cheaper_but_much_worse_reputation_is_not_cheaper():
    res = compare_offers(ORIG, [cand("bad", 900_000, reputation=0.4)])
    assert res["cheaper"] == [] and res["excluded"][0]["merchant"] == "bad"


def test_unknown_reputation_is_allowed_with_a_note():
    res = compare_offers(ORIG, [cand("u", 900_000, reputation=None)])
    assert res["cheaper"][0]["notes"] == ["reputasi belum dapat dibandingkan"]


def test_far_below_market_median_is_excluded():
    cs = [cand("m1", 1_050_000), cand("m2", 1_100_000), cand("m3", 1_000_500), cand("cheap", 500_000)]
    res = compare_offers(ORIG, cs)
    ex = {e["merchant"]: e["reason"] for e in res["excluded"]}
    assert "cheap" in ex and "di bawah pasar" in ex["cheap"] and "cheap" not in names(res["cheaper"])


def test_premium_needs_two_verified_advantages():
    one = cand("one", 1_100_000, label_tier=1.0, label_text="Official Store")
    two = cand("two", 1_120_000, label_tier=1.0, label_text="Official Store", sold=5000)
    res = compare_offers(ORIG, [one, two])
    assert names(res["premium"]) == ["two"] and len(res["premium"][0]["advantages"]) == 2 and res["premium"][0]["you_get"]


def test_premium_above_the_limit_is_not_premium():
    c = cand("dear", 1_400_000, label_tier=1.0, sold=5000, warranty_return=True)
    assert compare_offers(ORIG, [c])["premium"] == []
    assert names(compare_offers(ORIG, [c], max_premium_pct=50)["premium"]) == ["dear"]


def test_unverified_signals_never_count():
    c = cand("shot", 1_100_000, label_tier=1.0, sold=5000, warranty_return=True, verified=False)
    assert compare_offers(ORIG, [c])["premium"] == []


def test_high_risk_and_rejected_never_appear():
    cs = [cand("hr", 800_000, risk_status="high_risk"), cand("rej", 800_000, match_class="rejected"),
          cand("eq", 800_000, match_class="equivalent"), cand("gone", 800_000, availability="known_unavailable"),
          cand("noprice", 800_000, price_in_source=False)]
    res = compare_offers(ORIG, cs)
    assert res["cheaper"] == [] and res["premium"] == [] and len(res["excluded"]) == 5
    assert names(compare_offers(ORIG, cs, allow_equivalent=True)["cheaper"]) == ["eq"]


def test_no_candidates_gives_empty_lists_and_an_honest_note():
    res = compare_offers(ORIG, [])
    assert res["cheaper"] == [] and res["premium"] == [] and res["notes"]
    assert compare_offers({**ORIG, "total_cost": None}, [cand("a", 1)])["notes"]


def test_caution_seller_is_not_offered_when_the_original_is_not_caution():
    from decimal import Decimal as D
    from ventra_core.compare import compare_offers
    orig = {"total_cost": D(18140000), "risk_status": "insufficient_information", "reputation": None, "verified": True}
    cand = {"merchant": "Digimap", "total_cost": D(15999000), "match_class": "identical", "risk_status": "caution", "price_in_source": True,
            "availability": "unknown", "reputation": None}
    res = compare_offers(orig, [cand])
    assert res["cheaper"] == [] and res["excluded"][0]["reason"] == "penjualnya berstatus Waspada"
    assert compare_offers({**orig, "risk_status": "caution"}, [cand])["cheaper"]      # same status: still comparable


def test_caution_only_for_missing_proof_does_not_drop_the_store():
    """'Waspada' because payment protection / price plausibility is not yet shown is not a warning sign: an official reseller stays comparable."""
    from decimal import Decimal as D
    from ventra_core.compare import compare_offers
    orig = {"total_cost": D(18140000), "risk_status": "insufficient_information", "reputation": None, "verified": True}
    cand = {"merchant": "Digimap", "total_cost": D(15999000), "match_class": "identical", "risk_status": "caution", "price_in_source": True,
            "availability": "unknown", "reputation": None, "warning_signs": False}
    res = compare_offers(orig, [cand])
    assert res["cheaper"] and not res["excluded"]
    assert "Penjual belum dapat dinilai sepenuhnya dari sumber publik" in res["cheaper"][0]["drawbacks"]


def test_has_warning_signs_reads_the_rule_trace():
    from ventra_api.smart_purchase import has_warning_signs
    assert not has_warning_signs({"rule_trace": ["rule3: payment protection not documented"]})
    assert not has_warning_signs({"rule_trace": ["rule3: price plausibility unknown or implausible"]})
    assert has_warning_signs({"rule_trace": ["rule3: medium/high negative indicator present"]})
    assert has_warning_signs({"rule_trace": ["rule3: >=2 different low-severity negative indicators"]})
