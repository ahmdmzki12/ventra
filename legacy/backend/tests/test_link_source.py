import pytest
from ventra_api.link_source import classify_link
from ventra_api.pipeline_core import parse_count, parse_rating, text_present
from decimal import Decimal as D


@pytest.mark.parametrize("url,kind,platform", [
    ("https://shopee.co.id/Produk-i.123.456", "marketplace", "Shopee"), ("https://shope.ee/abc", "marketplace", "Shopee"),
    ("https://id.shp.ee/xyz", "marketplace", "Shopee"), ("https://www.tokopedia.com/toko/produk", "marketplace", "Tokopedia"),
    ("https://tokopedia.link/abc", "marketplace", "Tokopedia"), ("https://vt.tokopedia.com/t/abc", "marketplace", "TikTok Shop"),
    ("https://shop.tiktok.com/view/product/1", "marketplace", "TikTok Shop"), ("https://www.lazada.co.id/products/x.html", "marketplace", "Lazada"),
    ("https://s.lazada.co.id/abc", "marketplace", "Lazada"), ("https://www.blibli.com/p/x", "marketplace", "Blibli"),
    ("https://www.bukalapak.com/p/x", "marketplace", "Bukalapak"), ("https://www.zalora.co.id/x", "marketplace", "Zalora"),
    ("https://www.facebook.com/marketplace/item/1", "social", "Facebook"), ("https://m.facebook.com/x", "social", "Facebook"),
    ("https://fb.me/x", "social", "Facebook"), ("https://www.instagram.com/p/x", "social", "Instagram"),
    ("https://wa.me/628123", "social", "WhatsApp"), ("https://api.whatsapp.com/send?phone=1", "social", "WhatsApp"),
    ("https://www.tiktok.com/@a/video/1", "social", "TikTok"), ("https://x.com/a/status/1", "social", "X (Twitter)"),
    ("https://t.me/jualan", "social", "Telegram"), ("https://tokoku.example.com/produk", "web_store", "tokoku.example.com"),
])
def test_classify_link_domains(url, kind, platform):
    r = classify_link(url)
    assert (r["kind"], r["platform"]) == (kind, platform)


@pytest.mark.parametrize("url", ["ftp://shopee.co.id/x", "javascript:alert(1)", "https://127.0.0.1/x", "http://localhost:8000/x",
                                 "https://intranet/x", "https://printer.local/x", "", "https://[::1]/x"])
def test_classify_link_unsupported(url):
    r = classify_link(url)
    assert r["kind"] == "unsupported" and r["message"]


def test_tracking_parameters_removed_but_product_ids_kept():
    r = classify_link("https://shopee.co.id/item?itemid=55&shopid=7&utm_source=ig&spm=a.b&sp_atk=z&fbclid=q")
    assert "itemid=55" in r["normalized_url"] and "shopid=7" in r["normalized_url"]
    assert not any(t in r["normalized_url"] for t in ("utm_", "spm=", "sp_atk", "fbclid"))


def test_parse_count_and_rating():
    assert parse_count("10RB+ terjual") == 10000 and parse_count("1,2rb") == 1200 and parse_count("5 jt") == 5_000_000
    assert parse_count("1.234 ulasan") == 1234 and parse_count("terjual 87") == 87 and parse_count("tidak ada") is None and parse_count(None) is None
    assert parse_rating("4,9") == D("4.9") and parse_rating("4.8/5") == D("4.8") and parse_rating("7") is None and parse_rating("") is None


def test_text_present_requires_the_text_in_the_source():
    page = "Toko ABC  ·  Rating 4.9 (1,2rb penilaian) · 10RB+ terjual"
    assert text_present("10rb+ terjual", page) and text_present("4.9", page)
    assert not text_present("4.7", page) and not text_present("", page) and not text_present("x" * 200, "x" * 300)
