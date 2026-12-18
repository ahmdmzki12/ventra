"""Which pages may carry an offer, the market price reference, and what counts as a verified store label."""
import re
from decimal import Decimal

from conftest import FakeLLM, FakeSearch, items, register
from test_pipeline import mk_upload
from ventra_api.pipeline_core import focus_text, text_near, text_present
from ventra_api.smart_purchase import (DEAD_PAGE, foreign_source, is_shop_source, normalize_listing, price_above_market,
                                       shop_priority)


def test_news_reviews_and_comparisons_are_not_shops():
    assert not is_shop_source("https://www.liputan6.com/tekno/read/6137685/iphone-16-turun-harga")
    assert not is_shop_source("https://inet.detik.com/consumer/d-8101345/harga-iphone")
    assert not is_shop_source("https://www.batamnews.co.id/berita-125804-harga-iphone-turun")
    assert not is_shop_source("https://www.blibli.com/promosi/iphone-16-plus-vs-iphone-17-hta")
    assert not is_shop_source("https://www.dailybandung.com/2025/12/01/daftar-harga-iphone-terbaru")
    assert not is_shop_source("https://example.id/x", "iPhone 16 Plus vs iPhone 17, Layar Besar atau Fitur Baru?")
    assert is_shop_source("https://www.tokopedia.com/tokosandal/eiger-kinabalu-42", "Sandal Eiger Kinabalu 42 - Toko Sandal Jaya")
    assert is_shop_source("https://bstore.co.id/product/iphone-16-plus-128gb-new-unit-garansi-resmi")


def test_foreign_shops_and_reading_priority():
    assert foreign_source("https://heromoto.co.uk/bikes")
    assert foreign_source("https://www.apple.com/ca/shop/buy-iphone/iphone-16")
    assert foreign_source("https://www.klarna.com/de/shopping/pl/cl1/1")
    assert not foreign_source("https://www.apple.com/id/shop/buy-iphone/iphone-16")
    assert not foreign_source("https://eiger.id/products/kinabalu")
    assert shop_priority("https://www.tokopedia.com/a/b-123") == 0
    assert shop_priority("https://bstore.co.id/product/x") == 1
    assert shop_priority("https://bstore.co.id/") == 2
    assert shop_priority("https://jbhifi.com.au/products/x") == 3


def test_removed_listing_page_is_detected():
    assert DEAD_PAGE.search("Dikirim ke Jakarta Pusat Waduh, tujuanmu nggak ada! Mungkin kamu salah jalan")
    assert not DEAD_PAGE.search("Apple iPhone 16 Plus Rp17.380.000 Terjual 50+")


def test_whole_word_matching_and_store_block():
    assert not text_present("Mall", "Choose a small size")
    assert text_present("Mall", "Gundala Phone Mall 4.9")
    assert text_near("Mall", "Gundala Phone", "Gundala Phone Mall Follow 4.9(9 rb)")
    assert not text_near("Mall", "Gundala Phone", "Daftar Mall " + "x " * 400 + "Gundala Phone Follow 4.9")
    long = "menu " * 2000 + "Rp18.132.000 harga " + "spesifikasi " * 500 + "Gundala Phone Follow 4.9(9 rb) 190 total barang"
    f = focus_text(long, 2600)
    assert "Rp18.132.000" in f and "4.9(9 rb)" in f and len(f) <= 2600


def test_label_in_meta_description_is_not_a_verified_badge():
    raw = {"product": {"name": "iPhone 16 Plus", "brand": "Apple", "model": "iPhone 16 Plus"}, "price": {"amount": 18132000},
           "seller": {"display_name": "Gundala Phone"}, "store": {"label": {"text_as_seen": "Mall"}}}
    page = "Data terstruktur halaman: Deskripsi: Beli iPhone 16 Plus di Gundala Phone Mall. Isi halaman: Gundala Phone Follow 4.9(9 rb)"
    body = "Isi halaman: Gundala Phone Follow 4.9(9 rb)"
    assert normalize_listing(raw, page_text=page)["store"]["label"]["status"] == "verified"        # old behaviour
    assert normalize_listing(raw, page_text=page, label_text=body)["store"]["label"] is None


def test_price_far_above_market():
    assert price_above_market(Decimal(1000000), [Decimal(25000), Decimal(36000), Decimal(50000)]) == Decimal(36000)
    assert price_above_market(Decimal(60000), [Decimal(25000), Decimal(36000), Decimal(50000)]) is None
    assert price_above_market(Decimal(1000000), [Decimal(25000), Decimal(36000)]) is None       # too few comparables


EXACT = [
    ("https://www.liputan6.com/lifestyle/read/1/sandal-hero-viral", "Sandal Hero viral di media sosial", "Sandal Hero rdm dijual Rp 950.000 kata netizen"),
    ("https://heromoto.co.uk/bikes", "Hero Motorcycles UK", "Hero Xpulse 200 motorcycle £1,799"),
]
MARKET = [
    ("https://www.tokopedia.com/tokoanak/sandal-jepit-anak-spiderman", "Sandal Jepit Anak Spiderman - Toko Anak", "Sandal jepit anak laki-laki Rp 25.000"),
    ("https://www.tokopedia.com/kidsfoot/sandal-jepit-anak-batman", "Sandal Jepit Anak Batman - Kids Foot", "Sandal jepit anak cowok karakter Rp 36.000"),
    ("https://shopee.co.id/Sandal-Jepit-Anak-i.1.2", "Sandal Jepit Anak Karakter", "Sandal jepit anak Rp 49.900 terjual 1rb+"),
    ("https://www.tokopedia.com/grosir/sandal-jepit-anak-lusin", "Sandal Jepit Anak 1 Lusin", "Grosir 12 pasang Rp 240.000"),
]


def market_llm():
    def listing(_):
        return {"product": {"name": "jepit anak cowo Hero rdm model UK 30", "type": "sandal jepit anak", "brand": "Hero", "model": "rdm",
                            "variant": "UK 30", "condition": "new", "category": "generic"},
                "search_query": "sandal anak Hero rdm", "broad_query": "sandal jepit anak", "platform_seen": "Shopee",
                "price": {"amount": 1000000, "text_as_seen": "Rp1.000.000"}, "seller": {"display_name": None, "claims": []},
                "payment_requested": "marketplace_checkout", "urgency_language": [], "readable": True, "warranty_return_claims": []}

    def offers(user):
        out = []
        for it in items(user):
            m = re.search(r"Rp ([\d.]+)", it["text"])
            if m:
                out.append({"evidence_id": it["id"], "merchant": it["title"].split(" - ")[-1], "price": m.group(1), "availability": "unknown",
                            "product": {"type": "sandal jepit anak", "brand": "Hero", "model": "rdm", "condition": "new"}})
        return {"offers": out}

    def market_prices(user):
        out = []
        for it in items(user):
            m = re.search(r"Rp ([\d.]+)", it["text"])
            if m and "Grosir" not in it["text"]:
                out.append({"evidence_id": it["id"], "name": it["title"], "price": m.group(1).replace(".", "")})
        out.append({"evidence_id": "E999", "name": "made up", "price": 10})          # unknown evidence: dropped
        return {"items": out}

    return FakeLLM({"listing": listing, "offers": offers, "market_prices": market_prices,
                    "summary": {"summary": "Harga penawaran ini jauh di atas harga sandal sejenis."}})


def test_screenshot_market_reference_flags_price_far_above_market(make_client):
    search = FakeSearch([("sandal jepit anak", MARKET), ("hero rdm", EXACT)])
    c, _ = make_client(market_llm(), search)
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [mk_upload(c, h)]}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    assert c.get(f"/api/v1/missions/{mid}", headers=h).json()["status"] == "completed"
    rep = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()
    assert rep["validation"]["ok"], rep["validation"]
    r = rep["report"]
    s = r["simple"]
    assert s["product"]["platform"] == "Shopee" and s["product"]["source"] == "Screenshot halaman Shopee"
    assert s["market"]["count"] == 3 and s["market"]["median"] == "36000" and "_prices" not in s["market"]
    assert {x["price"] for x in s["market"]["examples"]} == {"25000", "36000", "49900"}
    assert any("jauh di atas harga produk sejenis" in w for w in s["watch"])
    assert any("sumbernya artikel/berita" in x for x in s["ignored_reasons"])
    assert not any("liputan6" in (o.get("url") or "") or "heromoto" in (o.get("url") or "") for o in r["offers"])
    assert any("checkout resmi Shopee" in t for t in s["tips"])
    assert any(q.startswith("jual sandal jepit anak") for q in search.queries)


def test_marketplace_page_with_only_structured_data_is_enriched_by_reader():
    from types import SimpleNamespace
    from ventra_api.pipeline_core import Ctx
    from ventra_api.providers import FetchedPage, FetchError

    direct = FetchedPage("u", "t", "Data terstruktur halaman: Nama produk: X; Harga: Rp 100.", {"name": "X", "price": "100"})

    class Reader:
        calls = 0

        def read(self, url):
            Reader.calls += 1
            return FetchedPage(url, "", "Toko X Follow 4.9(9 rb)", {}, "reader")

    spent = []
    fake = SimpleNamespace(fetch=lambda url: direct, prov=SimpleNamespace(reader=Reader()), s=SimpleNamespace(max_fetches=20),
                           spend=lambda kind, cap: spent.append(kind))
    page = Ctx.read_page(fake, "u", enrich=True)
    assert page.via == "direct+reader" and "4.9(9 rb)" in page.text and page.text.startswith("Data terstruktur")
    assert Ctx.read_page(fake, "u").via == "direct" and Reader.calls == 1          # no enrichment unless asked

    def fail(url):
        raise FetchError("page has too little readable text")
    fake.fetch = fail
    assert Ctx.read_page(fake, "u").via == "reader"


SHOPEE_URL = "https://shopee.co.id/KAMERA-SONY-A6000-FULLSETBOX-MULUSS-100-ORI-i.242578876.3985713753"
SHOPEE_RESULTS = [
    ("https://shopee.co.id/Sony-A6000-Fullsetbox-i.242578876.3985713753", "Jual KAMERA SONY A6000 FULLSETBOX MULUSS 100% ORI",
     "KAMERA SONY A6000 FULLSETBOX MULUSS 100% ORI Rp5.699.000 4.9 terjual 1RB+"),
    ("https://shopee.co.id/Lensa-Sony-i.1.2", "Lensa Sony 50mm", "Lensa Sony 50mm Rp2.000.000"),
]


def test_unreadable_shopee_link_is_read_from_search_results_without_asking_the_user(make_client):
    from conftest import FakeLLM as _L

    def listing(user):
        assert "listing yang sama" in user and "Lensa Sony" not in user    # only results about THIS listing reach the model
        return {"product": {"name": "KAMERA SONY A6000 FULLSETBOX", "type": "kamera", "brand": "Sony", "model": "A6000", "condition": "used", "category": "generic"},
                "search_query": "kamera Sony A6000", "price": {"amount": 5699000, "text_as_seen": "Rp5.699.000"}, "seller": {"display_name": None, "claims": []},
                "payment_requested": "unknown", "urgency_language": [], "readable": True, "warranty_return_claims": [],
                "product_stats": {"rating": {"text_as_seen": "4.9"}, "sold": {"text_as_seen": "1RB+"}}}

    llm = _L({"listing": listing, "offers": {"offers": []}, "summary": {"summary": "Data listing diambil dari hasil pencarian."}})
    c, _ = make_client(llm, FakeSearch([("kamera sony a6000", SHOPEE_RESULTS)]))
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": SHOPEE_URL}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    m = c.get(f"/api/v1/missions/{mid}", headers=h).json()
    assert m["status"] == "completed", m                               # no 'Perlu informasi tambahan' form
    r = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()["report"]
    s = r["simple"]
    assert s["product"]["price"] == "5699000" and s["product"]["source"] == "Tautan Shopee (dibaca dari hasil pencarian)"
    facts = {f["label"]: f for f in s["facts"]}
    assert facts["Rating produk"]["status"] == "unverified" and facts["Rating produk"]["status_text"] == "Dari hasil pencarian (belum dicek)"
    assert not any("Rating" in g for g in s["good"])                   # numbers from search snippets never count as reassuring


def test_listing_and_store_keys():
    from ventra_api.smart_purchase import is_product_page, listing_key, shop_key, shop_name_from_url
    a = "https://shopee.co.id/KAMERA-SONY-A6000-i.242578876.3985713753"
    assert listing_key(a) == listing_key("https://shopee.co.id/Sony-A6000-Fullsetbox-i.242578876.3985713753?x=1") == listing_key("https://shopee.co.id/product/242578876/3985713753")
    assert shop_key(a) == shop_key("https://shopee.co.id/Lensa-i.242578876.111") != shop_key("https://shopee.co.id/Lensa-i.9.111")
    assert shop_key("https://www.tokopedia.com/gundalaphone/iphone-16-plus-1731383321694668026") == "tokopedia-shop:gundalaphone"
    assert shop_name_from_url("https://www.tokopedia.com/runningstorecam/kamera-sony-a6000-1732528660555793801") == "runningstorecam"
    assert is_product_page("https://shopee.co.id/product/242578876/3985713753")
    assert not is_product_page("https://shopee.co.id/list/Sony/A6000/Kamera")
    assert not is_product_page("https://shopee.co.id/search?keyword=sony+a6000")
    assert not is_product_page("https://www.tokopedia.com/find/iphone-16-plus-teal")
    assert is_product_page("https://www.blibli.com/p/sony-a6000/ps--ABC-123")


def test_reader_batch_skips_shopee_and_matches_echoed_urls():
    from ventra_api.providers import TavilyReader
    from ventra_api.smart_purchase import reader_skipped

    assert reader_skipped("https://shopee.co.id/x-i.1.2") and not reader_skipped("https://www.tokopedia.com/a/b")

    class Resp:
        status_code = 200

        def json(self):
            return {"results": [{"url": "https://www.tokopedia.com/a/b/", "raw_content": "Toko A Follow 4.9(9 rb) " * 5}]}

    class Client:
        def post(self, *a, **k):
            return Resp()

    r = TavilyReader("k", client=Client(), resolver=lambda *a, **k: [(2, 1, 6, "", ("93.184.216.34", 0))])
    out = r.read_many(["https://tokopedia.com/a/b"])
    assert "4.9(9 rb)" in out["https://tokopedia.com/a/b"].text

    class Bad(Resp):
        status_code = 500

        def json(self):
            return ["unexpected"]
    Client.post = lambda self, *a, **k: Bad()
    assert isinstance(r.read_many(["https://tokopedia.com/a/b"])["https://tokopedia.com/a/b"], Exception)


def test_search_pages_same_store_and_platform_names_are_not_alternative_stores(make_client):
    from conftest import FakeLLM as _L
    results = [
        ("https://shopee.co.id/search?keyword=sony+a6000", "Jual sony a6000", "KAMERA SONY A6000 Rp5.499.000"),
        ("https://shopee.co.id/Sony-A6000-Lain-i.242578876.555", "Sony A6000 lensa kit", "Sony A6000 lensa kit Rp6.000.000"),   # same store
        ("https://www.tokopedia.com/storea/sony-a6000-body-1", "Sony A6000 - Store A", "Sony A6000 Rp6.100.000"),
        ("https://www.tokopedia.com/storeb/sony-a6000-body-2", "Sony A6000 - Store B", "Sony A6000 Rp6.100.000"),         # same price, other store
    ]

    def listing(_):
        return {"product": {"name": "KAMERA SONY A6000", "type": "kamera", "brand": "Sony", "model": "A6000", "condition": "used", "category": "generic"},
                "search_query": "kamera Sony A6000", "price": {"amount": 5699000, "text_as_seen": "Rp5.699.000"}, "seller": {"display_name": None, "claims": []},
                "payment_requested": "unknown", "urgency_language": [], "readable": True, "warranty_return_claims": []}

    def offers(user):
        out = []
        for it in items(user):
            m = re.search(r"Rp([\d.]+)", it["text"])
            out.append({"evidence_id": it["id"], "merchant": "Shopee" if "shopee" in it["url"] else "Tokopedia", "price": m.group(1), "availability": "unknown",
                        "product": {"type": "kamera", "brand": "Sony", "model": "A6000", "condition": "used"}})
        return {"offers": out}

    llm = _L({"listing": listing, "offers": offers, "summary": {"summary": "Ringkasan penawaran kamera dari beberapa toko."}})
    search = FakeSearch([("kamera sony a6000", results + SHOPEE_RESULTS[:1])])
    c, _ = make_client(llm, search)
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": SHOPEE_URL}}, headers=h).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=h)
    r = c.get(f"/api/v1/missions/{mid}/report", headers=h).json()["report"]
    alts = [o for o in r["offers"] if not o["is_original"]]
    assert sorted(o["merchant"] for o in alts) == ["storea", "storeb"], alts      # store handle instead of 'Tokopedia'; both kept
    assert not any("242578876" in (o["url"] or "") for o in alts)                # the listing itself and its store are excluded
    assert any("halaman daftar/pencarian" in x for x in r["simple"]["ignored_reasons"])
    assert not any(q.lower().startswith(('"shopee"', '"tokopedia"')) for q in search.queries)   # platforms are not investigated as sellers


def test_selling_words_are_not_urgency_but_pay_now_pressure_is():
    from ventra_api.smart_purchase import is_urgency
    for t in ("TERLARIS SHOPEE!!! BEST SELLER", "100% ORI BEST QUALITY", "READY STOCK", "Promo"):
        assert not is_urgency(t)
    for t in ("transfer hari ini juga", "stok terakhir, DP sekarang", "promo berakhir 1 jam lagi", "sisa 2 unit, buruan"):
        assert is_urgency(t)


def test_search_snippets_are_cleaned_of_broken_page_text():
    import httpx
    from ventra_api.providers import TavilySearch
    body = {"results": [{"url": "https://www.tokopedia.com/a/b", "title": "X",
                         "content": "![Gambar X dari Toko undefined Tokopedia](https://img.example/x.jpg) Gambar X dari Toko undefined 1 Tokopedia Rp1.000.000"}]}
    client = httpx.Client(transport=httpx.MockTransport(lambda r: httpx.Response(200, json=body)))
    r = TavilySearch("k", client=client).search("x")[0]
    assert "undefined" not in r.snippet and "Rp1.000.000" in r.snippet
