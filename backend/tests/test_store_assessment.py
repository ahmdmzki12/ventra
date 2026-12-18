"""How VENTRA judges the store behind a listing: verified page data vs screenshot/manual data, marketplace buyer protection,
platform-specific requests for more data, and graceful degradation when the search provider fails."""
import json
import re

from conftest import FakeFetcher, FakeLLM, FakeSearch, items, png_bytes, register
from test_pipeline import SP_SEARCH, mk_upload, sp_llm
from ventra_api.providers import ProviderError

TOKO_URL = "https://www.tokopedia.com/tokoa/iphone-13-128gb"
TOKO_PAGE = ("Apple iPhone 13 128GB Garansi Resmi - TokoA Official Store. Harga Rp 11.500.000. Rating toko 4.9 (2,5rb penilaian). "
             "Bergabung 4 tahun lalu. Jakarta Barat. Produk: 4.9 dari 1,3rb ulasan, 10RB+ terjual. Bayar aman lewat checkout Tokopedia.")
STAT = lambda t: {"text_as_seen": t}


def listing_with_store(seller="TokoA", **over):
    base = {"product": {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new", "category": "phone"},
            "price": {"amount": 11500000, "text_as_seen": "Rp 11.500.000"}, "seller": {"display_name": seller, "claims": []},
            "payment_requested": "marketplace_checkout", "urgency_language": [], "readable": True, "warranty_return_claims": ["Garansi Resmi"],
            "store": {"rating": STAT("4.9"), "rating_count": STAT("2,5rb penilaian"), "label": STAT("Official Store"), "joined": STAT("Bergabung 4 tahun lalu"),
                      "location": STAT("Jakarta Barat"), "sold": STAT(None)},
            "product_stats": {"rating": STAT("4.9"), "review_count": STAT("9.999 ulasan"), "sold": STAT("10RB+ terjual")}}   # 9.999 is NOT on the page
    base.update(over)
    return base


def trust_no_payment_info(user):
    ids = [i["id"] for i in items(user)]
    return {"seller_identity": {"resolved": True, "same_entity_evidence_ids": ids}, "indicators": [], "payment_protection_documented": None}


def run(c, h, inp):
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": inp}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    return mid, c.get(f"/api/v1/missions/{mid}", headers=h).json()


def report(c, h, mid):
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()
    assert rep["validation"]["ok"], rep["validation"]
    return rep["report"]


def test_marketplace_page_with_verified_store_data(make_client):
    llm = sp_llm()
    llm.handlers.update(listing=listing_with_store(), trust=trust_no_payment_info)
    c, _ = make_client(llm, FakeSearch(SP_SEARCH), FakeFetcher({TOKO_URL: TOKO_PAGE}))
    h = register(c)
    mid, m = run(c, h, {"url": TOKO_URL})
    assert m["status"] == "completed", m
    r = report(c, h, mid)
    inds = {i["code"]: i for i in r["risk"]["indicators"]}
    assert {"official_store_label", "strong_store_rating", "long_store_history"} <= set(inds)
    assert all(i["polarity"] == "positive" and i["severity"] == "low" for k, i in inds.items() if k in ("official_store_label", "strong_store_rating"))
    # a marketplace checkout page documents buyer protection; but the status still needs plausible price etc.
    assert r["risk"]["status"] in ("caution", "lower_risk")
    sec2 = " ".join(x["text"] for x in r["sections"][1]["claims"])
    assert "Rating toko: 4.9" in sec2 and "Label toko: Official Store" in sec2 and "10RB+ terjual" in sec2
    assert "9.999" not in json.dumps(r)                       # a number the model 'saw' but the page does not contain is dropped
    orig = next(o for o in r["offers"] if o["is_original"])
    assert orig["reputation"] is not None and orig["components"]["reputation"] == orig["reputation"]
    assert any(i["code"] == "official_store_label" for i in r["risk"]["indicators"])
    sec11 = " ".join(x["text"] for x in r["sections"][10]["claims"])
    assert "Perlindungan pembeli platform terdokumentasi" in sec11    # checkout on the marketplace page itself
    tasks = [e["payload"].get("task") for e in c.get(f"/api/v1/missions/{mid}/events", headers=h).json()["events"]]
    assert "reputation" in tasks
    assert "skor 0." not in json.dumps(r)                     # no bare score number in the report text
    assert '"identical"' not in json.dumps([s for s in r["sections"]], ensure_ascii=False)


def test_screenshot_good_signs_do_not_count_but_warning_signs_do(make_client):
    shot = listing_with_store(seller="Toko Baru Sekali", payment_requested="unknown",
                              store={"rating": STAT("5.0"), "rating_count": STAT("3 penilaian"), "label": STAT("Official Store"), "joined": STAT("Bergabung 1 bulan lalu"), "sold": STAT("5RB+")},
                              product_stats={"rating": STAT("5.0"), "review_count": STAT("4 ulasan")})
    llm = sp_llm()
    llm.handlers["listing"] = shot
    c, _ = make_client(llm, FakeSearch(SP_SEARCH))
    h = register(c)
    mid, m = run(c, h, {"upload_ids": [mk_upload(c, h)]})
    assert m["status"] == "completed", m
    r = report(c, h, mid)
    codes = {i["code"] for i in r["risk"]["indicators"]}
    assert "official_store_label" not in codes and "strong_store_rating" not in codes      # unverified reassurance is ignored
    assert {"few_reviews_high_rating", "new_store_high_volume"} <= codes                   # unverified warnings still count
    assert r["risk"]["status"] != "lower_risk"
    text = json.dumps(r, ensure_ascii=False)
    assert "belum dapat diverifikasi" in text
    orig = next(o for o in r["offers"] if o["is_original"])
    assert orig["reputation"] is None                                                       # screenshot numbers never raise the score


def test_unreadable_marketplace_link_uses_the_data_typed_by_the_user(make_client):
    llm = sp_llm()
    llm.handlers["parse_product"] = {"brand": "Apple", "model": "iPhone 13", "storage": "128GB", "condition": "new", "category": "phone"}
    c, _ = make_client(llm, FakeSearch(SP_SEARCH), FakeFetcher())
    h = register(c)
    mid, m = run(c, h, {"url": "https://shopee.co.id/iPhone-13-i.1.2",
                        "manual": {"product": "Apple iPhone 13 128GB baru", "price": "11.400.000", "seller": "TokoQ",
                                   "store_rating": "4,2", "sold": "50", "store_label": "Star"}})
    assert m["status"] == "completed", m
    r = report(c, h, mid)
    sec2 = [x for x in r["sections"][1]["claims"] if x["text"].startswith("Rating toko")]
    assert sec2 and sec2[0]["kind"] == "user_provided" and "diisi pengguna" in sec2[0]["text"]


def test_social_link_message_names_the_platform(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch(), FakeFetcher())
    h = register(c)
    _, m = run(c, h, {"url": "https://www.facebook.com/marketplace/item/123"})
    assert m["status"] == "waiting_for_input" and "Facebook" in m["question"]["message"]


class BrokenSearch:
    def __init__(self):
        self.queries = []

    def search(self, query, max_results=5):
        self.queries.append(query)
        raise ProviderError("search provider returned HTTP 503")


def test_search_outage_still_produces_an_honest_report(make_client):
    llm = sp_llm()
    llm.handlers["listing"] = listing_with_store(seller="TokoZ", payment_requested="unknown")
    c, _ = make_client(llm, BrokenSearch())
    h = register(c)
    mid, m = run(c, h, {"upload_ids": [mk_upload(c, h)]})
    assert m["status"] == "completed", m
    r = report(c, h, mid)
    text = json.dumps(r, ensure_ascii=False)
    assert "Layanan pencarian sedang gangguan" in text
    assert r["risk"]["status"] == "insufficient_information" and len(r["offers"]) == 1
