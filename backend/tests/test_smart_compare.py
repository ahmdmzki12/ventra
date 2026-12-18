"""Regression for the 'sandal -> motorbike shop' report, the cheaper/premium groups, the plain-language block and the page reader."""
import json
import re

from conftest import FakeFetcher, FakeLLM, FakeSearch, items, register
from test_pipeline import mk_upload
from ventra_api.providers import FetchedPage, FetchError
from ventra_api.validator import has_banned

RESULTS = [
    ("https://www.tokopedia.com/tokosandal/eiger-kinabalu-42", "Sandal Eiger Kinabalu 42 - Toko Sandal Jaya",
     "Sandal gunung Eiger Kinabalu ukuran 42 Rp 920.000 Rating 4.9 (1,2rb ulasan) 3rb+ terjual"),
    ("https://www.tokopedia.com/eiger-official/eiger-kinabalu-42", "Sandal Eiger Kinabalu 42 - Eiger Official Store",
     "Eiger Official Store. Sandal gunung Eiger Kinabalu 42 Rp 1.150.000 Rating 4.9 (3rb ulasan) 5rb+ terjual Garansi resmi 1 tahun"),
    ("https://heromoto.co.uk/bikes", "Hero Motorcycles UK", "Hero Xpulse 200 motorcycle £1,799 finance available"),
    ("https://motor.example.co.id/hero", "Hero Xpulse sepeda motor", "Jual sepeda motor Hero Xpulse Rp 30.000.000"),
]


def llm():
    def listing(_):
        return {"product": {"name": "Sandal Eiger Kinabalu 42", "type": "sandal", "brand": "Eiger", "model": "Kinabalu", "variant": "42",
                            "condition": "new", "category": "generic"}, "search_query": "sandal Eiger Kinabalu 42",
                "price": {"amount": 1000000, "text_as_seen": "Rp 1.000.000"}, "seller": {"display_name": "Sandal Murah Kita", "claims": []},
                "payment_requested": "marketplace_checkout", "urgency_language": [], "readable": True, "warranty_return_claims": []}

    def offers(user):
        out = []
        for it in items(user):
            t = it["text"]
            m = re.search(r"Rp ([\d.]+)", t) or re.search(r"£([\d,]+)", t)
            kind = "sepeda motor" if re.search(r"motor", t, re.I) else "sandal"
            row = {"evidence_id": it["id"], "merchant": it["title"].split(" - ")[-1], "price": m.group(1), "availability": "unknown",
                   "product": {"type": kind, "brand": "Eiger" if "Eiger" in t else "Hero", "model": "Kinabalu" if "Kinabalu" in t else "Xpulse 200", "condition": "new"}}
            for key, pat in (("store_rating_text", r"Rating ([\d.]+)"), ("rating_count_text", r"\(([^)]*ulasan)\)"), ("sold_text", r"(\S+ terjual)")):
                mm = re.search(pat, t)
                row[key] = mm.group(1) if mm else None
            row["store_label_text"] = "Official Store" if "Official Store" in t else None
            row["warranty_return_claims"] = ["Garansi resmi 1 tahun"] if "Garansi resmi" in t else []
            out.append(row)
        return {"offers": out}

    return FakeLLM({"listing": listing, "offers": offers,
                    "summary": {"summary": "Penjual awal belum cukup dikenal. Ditemukan toko lain yang lebih murah dan toko resmi yang sedikit lebih mahal."}})


def run_mission(make_client, **kw):
    c, _ = make_client(llm(), FakeSearch([("sandal eiger", RESULTS)]), **kw)
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [mk_upload(c, h)]}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()
    assert rep["validation"]["ok"], rep["validation"]
    return rep["report"]


def test_other_currency_and_other_kind_of_item_are_never_alternatives(make_client):
    r = run_mission(make_client)
    merchants = {o["merchant"] for o in r["offers"]}
    assert not any("Hero" in m or "heromoto" in m or "motor" in m.lower() for m in merchants), merchants
    assert r["simple"]["ignored_results"] >= 2
    assert any("rupiah" in x for x in r["simple"]["ignored_reasons"])


def test_cheaper_and_premium_groups_from_structured_data(make_client):
    r = run_mission(make_client)
    comp = r["comparison"]
    assert [x["merchant"] for x in comp["cheaper"]] == ["Toko Sandal Jaya"]
    ch = comp["cheaper"][0]
    assert ch["diff_rp"] == "80000" and ch["diff_sign"] == "-" and ch["diff_pct"] == -8.0
    assert [x["merchant"] for x in comp["premium"]] == ["Eiger Official Store"]
    pr = comp["premium"][0]
    assert pr["diff_pct"] == 15.0 and len(pr["advantages"]) >= 2 and pr["you_get"]
    assert comp["max_premium_pct"] == 30
    evidence = {e["evidence_id"] for e in r["evidence"]}
    assert all(e in evidence for g in ("cheaper", "premium") for x in comp[g] for e in x["evidence_ids"])
    text = json.dumps(comp, ensure_ascii=False)
    assert not has_banned(text) and "terjamin" not in text


def test_plain_language_block(make_client):
    r = run_mission(make_client)
    s = r["simple"]
    assert s["headline"] and s["meaning"] and s["tips"] and s["label"] == "INFORMASI BELUM CUKUP"
    assert s["product"]["name"] == "Sandal Eiger Kinabalu 42" and s["product"]["price"] == "1000000"
    assert s["searched_for"] == "sandal Eiger Kinabalu 42"
    rows = {f["label"]: f for f in s["facts"]}
    assert rows["Rating toko"]["value"] == "Tidak ditemukan" and rows["Nama toko"]["value"] == "Sandal Murah Kita"
    shown = [f["value"] for f in s["facts"]] + [f["status_text"] for f in s["facts"]] + s["good"] + s["watch"] + s["tips"] + [s["headline"], s["meaning"]]
    assert all(isinstance(x, str) and x and x not in ("None", "null") for x in shown)
    assert r["layout_version"] == 2


class Reader:
    def __init__(self):
        self.urls = []

    def read(self, url):
        self.urls.append(url)
        return FetchedPage(url, "", "Sandal Eiger Kinabalu 42 Rp 1.000.000 Toko Gunung Rating toko 4.8 (650 penilaian) Bergabung 3 tahun lalu", {}, "reader")


def test_javascript_marketplace_page_is_read_through_the_page_reader(make_client):
    reader = Reader()
    L = llm()
    L.handlers["listing"] = lambda _: {**llm().handlers["listing"](_), "store": {"rating": {"text_as_seen": "4.8"}, "rating_count": {"text_as_seen": "650 penilaian"},
                                                                             "joined": {"text_as_seen": "Bergabung 3 tahun lalu"}}}
    c, app = make_client(L, FakeSearch([("sandal eiger", RESULTS)]), FakeFetcher())
    app.state.providers.reader = reader
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "https://www.tokopedia.com/tokogunung/sandal-eiger-kinabalu-42"}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    assert reader.urls
    r = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()["report"]
    rows = {f["label"]: f for f in r["simple"]["facts"]}
    assert rows["Rating toko"]["value"] == "4.8" and rows["Rating toko"]["status"] == "verified"


def test_read_page_falls_back_to_reader_and_keeps_direct_reason():
    from ventra_api.pipeline_core import Ctx, Providers

    class Repo:
        def clear_evidence(self, mid): pass

    class S:
        max_fetches = 5

    class Bad:
        def fetch(self, url):
            raise FetchError("page has too little readable text (login wall or dynamic page); a screenshot is needed")

    ctx = Ctx(Repo(), S(), Providers(None, None, Bad(), Reader()), {"id": "m", "owner": "o"})
    page = ctx.read_page("https://www.tokopedia.com/a/b")
    assert page.via == "reader" and "Rating toko 4.8" in page.text

    class BadReader:
        def read(self, url):
            raise FetchError("page reader returned HTTP 502")
    ctx2 = Ctx(Repo(), S(), Providers(None, None, Bad(), BadReader()), {"id": "m", "owner": "o"})
    try:
        ctx2.read_page("https://www.tokopedia.com/a/b")
        raise AssertionError("expected FetchError")
    except FetchError as e:
        assert "too little readable text" in str(e)


def test_validator_bans_quality_guarantees():
    for t in ("Kualitas terjamin!", "Produk terjamin kualitasnya", "Barang pasti asli", "Dijamin puas"):
        assert has_banned(t), t
    assert not has_banned("VENTRA tidak dapat menjamin bahwa penjual aman.")


def test_unreadable_marketplace_link_is_still_analysed_without_asking_the_user(make_client):
    # nothing readable and nothing indexed: the mission goes on from the title in the link, with the price marked unknown
    c, _ = make_client(FakeLLM(), FakeSearch(), FakeFetcher())
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "https://www.tokopedia.com/gundalaphone/iphone-16-plus-garansi-resmi-1731383321694668026"}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()
    assert rep["validation"]["ok"], rep["validation"]
    s = rep["report"]["simple"]
    assert s["product"]["price"] is None and s["product"]["name"] == "iphone 16 plus garansi resmi" and s["product"]["seller"] == "gundalaphone"
    assert "Harga listing ini tidak terbaca" in s["watch"][0]
    assert {"label": "Nama toko", "value": "gundalaphone", "status": "user_provided", "status_text": "Dari tautan (belum dicek)"} in s["facts"]
