from ventra_core.reviews import analyze_reviews, bayes_rating, reputation_score, store_age_months, store_label_tier
from ventra_core.risk import CAUTION, LOWER_RISK, Indicator, classify


def codes(**kw):
    return {f["code"] for f in analyze_reviews(**kw)}


def test_bayes_rating_pulls_few_reviews_towards_prior():
    assert bayes_rating(None, 10) is None
    few, many = bayes_rating(5.0, 2), bayes_rating(5.0, 2000)
    assert few < 4.2 < many and many > 4.95
    assert bayes_rating(5.0, None) == bayes_rating(5.0, 1)       # unknown count = almost no reviews


def test_reputation_unknown_is_none_and_never_good():
    assert reputation_score() is None
    assert reputation_score(rating=5.0, rating_count=3) < reputation_score(rating=4.8, rating_count=5000)
    assert 0 <= reputation_score(rating=4.9, rating_count=1200, sold=10000, label="Official Store") <= 1


def test_label_tiers():
    assert store_label_tier("Official Store")[1] == "official" and store_label_tier("LazMall")[1] == "official"
    assert store_label_tier("Star+")[1] == "high" and store_label_tier("Power Merchant")[1] == "mid"
    assert store_label_tier("Toko Biasa")[1] == "other" and store_label_tier(None) == (None, None)


def test_every_review_finding():
    assert "few_reviews_high_rating" in codes(rating=5.0, review_count=4)
    assert "low_rating" in codes(rating=3.6, review_count=80)
    assert "strong_review_volume" in codes(rating=4.8, review_count=900)
    assert "reviews_exceed_sales" in codes(review_count=500, sold=100)
    dup = [{"text": "Barang bagus", "stars": "5"}] * 4 + [{"text": "Pengiriman agak lama tapi sesuai deskripsi", "stars": "4"}]
    assert "duplicate_reviews" in codes(reviews=dup)
    short = [{"text": t, "stars": "5"} for t in ("mantap", "ok", "bagus gan", "top", "sip")]
    assert "generic_short_reviews" in codes(reviews=short)
    assert "official_store_label" in codes(label="Official Store")
    assert all(f["severity"] == "low" for f in analyze_reviews(rating=5.0, review_count=4, label="Mall", reviews=dup))


def test_store_level_findings():
    assert "store_rating_low" in codes(store_rating=4.2, store_rating_count=300)
    assert "store_rating_low" not in codes(store_rating=4.2, store_rating_count=5)          # too few ratings to judge
    assert "strong_store_rating" in codes(store_rating=4.9, store_rating_count=2000)
    assert "new_store_high_volume" in codes(store_age=1, store_sold=5000)
    assert "new_store" in codes(store_age=1) and "long_store_history" in codes(store_age=36)


def test_store_age_parsing():
    assert store_age_months("Bergabung 2 tahun lalu") == 24
    assert store_age_months("5 bulan") == 5 and store_age_months("Joined 3 weeks ago") == 0
    assert store_age_months("Bergabung sejak 2019", now_year=2026) == 84
    assert store_age_months("") is None and store_age_months("baru saja") is None


def test_low_signals_alone_do_not_raise_but_add_up_to_caution():
    ok = dict(identity_resolved=True, independent_sources=3, payment_protection_documented=True, price_plausible=True)
    one = [Indicator("new_store", "negative", "low", ("E1",), 1)]
    assert classify(one, **ok).status == LOWER_RISK
    two = one + [Indicator("few_reviews_high_rating", "negative", "low", ("E1",), 1)]
    r = classify(two, **ok)
    assert r.status == CAUTION and set(r.reasons) == {"new_store", "few_reviews_high_rating"}
    same_twice = one + [Indicator("new_store", "negative", "low", ("E2",), 1)]
    assert classify(same_twice, **ok).status == LOWER_RISK                                # same sign counted once
    positives = [Indicator(c, "positive", "low", ("E1",), 1) for c in ("official_store_label", "strong_store_rating", "long_store_history")]
    assert classify(positives, **{**ok, "payment_protection_documented": None}).status == CAUTION   # badges never lift the status
