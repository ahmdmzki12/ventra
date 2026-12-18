import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from statistics import median
from decimal import Decimal
from urllib.parse import urlsplit

from ventra_core import calc
from ventra_core.matching import REQUIRED_ATTRS, match_product
from ventra_core.ranking import DEFAULT_WEIGHTS, Offer, rank_offers
from ventra_core.compare import compare_offers
from ventra_core.reviews import analyze_reviews, reputation_score, store_age_months, store_label_tier
from ventra_core.risk import CAUTION, HIGH_RISK, INSUFFICIENT, LOWER_RISK, Indicator, classify, price_vs_market

from .link_source import classify_link, url_hints
from .pipeline_core import (READER_SKIP, BudgetExceeded, Ctx, NeedInput, domain, parse_count, parse_money, parse_rating, price_window, idr_price_window, text_near, text_present, focus_text, untrusted)
from .providers import FetchError, ProviderError, structured_text
from .validator import DISCLAIMER, has_banned

LABEL = {LOWER_RISK: "RISIKO LEBIH RENDAH", CAUTION: "WASPADA", HIGH_RISK: "RISIKO TINGGI", INSUFFICIENT: "INFORMASI BELUM CUKUP"}
# the rule engine (ventra_core) speaks English codes/sentences; users read Indonesian
REASON_ID = {
    "not enough independent evidence to assess": "bukti independen belum cukup untuk menilai",
    "payment protection not documented": "perlindungan pembayaran tidak terdokumentasi",
    "price plausibility not established": "kewajaran harga belum bisa dipastikan",
    "no serious indicators found in the sources checked": "tidak ditemukan indikator serius di sumber yang diperiksa",
    "high risk": "berisiko tinggi", "known unavailable": "diketahui tidak tersedia",
}


def reason_id(r):
    r = str(r)
    if r in REASON_ID:
        return REASON_ID[r]
    if r.startswith("match class"):
        return "produk tidak cukup mirip"
    return IND_LABEL.get(r, r)
CATALOG = {
    "independent_scam_reports": ("negative", "high"), "seller_identity_inconsistent": ("negative", "medium"),
    "no_verifiable_presence": ("negative", "medium"), "contact_info_inconsistent": ("negative", "medium"),
    "price_far_below_market": ("negative", "medium"), "off_platform_payment_requested": ("negative", "medium"),
    "urgency_pressure_language": ("negative", "low"), "no_warranty_or_return_info": ("negative", "low"),
    "established_store_presence": ("positive", "low"), "marketplace_buyer_protection_documented": ("positive", "low"),
    "authorized_reseller_listed_by_brand": ("positive", "low"), "consistent_cross_source_identity": ("positive", "low"),
}
IND_LABEL = {
    "independent_scam_reports": "Ada laporan penipuan dari sumber independen", "seller_identity_inconsistent": "Identitas penjual tidak konsisten antar sumber",
    "no_verifiable_presence": "Tidak ditemukan jejak publik yang dapat diperiksa", "contact_info_inconsistent": "Informasi kontak tidak konsisten",
    "price_far_below_market": "Harga jauh di bawah harga pasar pembanding", "off_platform_payment_requested": "Pembayaran diminta di luar perlindungan platform",
    "urgency_pressure_language": "Bahasa yang menekan pembeli untuk segera membayar", "no_warranty_or_return_info": "Tidak ada informasi garansi atau retur",
    "established_store_presence": "Toko memiliki jejak publik yang konsisten", "marketplace_buyer_protection_documented": "Perlindungan pembeli platform terdokumentasi",
    "authorized_reseller_listed_by_brand": "Tercantum sebagai reseller resmi oleh merek", "consistent_cross_source_identity": "Identitas konsisten di beberapa sumber",
}
# Store-reputation indicators are computed in code (ventra_core.reviews) from data read off the listing itself,
# never proposed by the model. All are 'low': a rating or a label alone never makes a seller 'lower risk'.
STORE_CATALOG = {
    "price_far_above_market": "negative", "store_rating_low": "negative", "low_rating": "negative", "few_reviews_high_rating": "negative", "reviews_exceed_sales": "negative",
    "duplicate_reviews": "negative", "generic_short_reviews": "negative", "new_store_high_volume": "negative", "new_store": "negative",
    "strong_review_volume": "positive", "strong_store_rating": "positive", "long_store_history": "positive", "official_store_label": "positive",
}
IND_LABEL |= {
    "price_far_above_market": "Harga jauh di atas harga pasar produk sejenis",
    "store_rating_low": "Rating toko lebih rendah dari umumnya", "low_rating": "Rating produk rendah",
    "few_reviews_high_rating": "Rating tinggi tetapi ulasannya sangat sedikit", "reviews_exceed_sales": "Jumlah ulasan tidak konsisten dengan jumlah terjual",
    "duplicate_reviews": "Banyak ulasan yang isinya sama persis", "generic_short_reviews": "Ulasan sangat singkat dan seragam",
    "new_store_high_volume": "Toko baru dengan angka penjualan sangat tinggi", "new_store": "Toko baru bergabung",
    "strong_review_volume": "Rating produk didukung banyak ulasan", "strong_store_rating": "Rating toko tinggi dari banyak penilaian",
    "long_store_history": "Toko sudah lama aktif di platform", "official_store_label": "Berlabel toko resmi/terkurasi platform",
}
# which listing fields a positive finding rests on: it only counts when every one of them was verified on the page
POSITIVE_BASIS = {"strong_review_volume": ("p.rating", "p.review_count"), "strong_store_rating": ("s.rating", "s.rating_count"),
                  "long_store_history": ("s.joined",), "official_store_label": ("s.label",)}
COND = {"new", "used", "refurbished", "unknown"}
COND_ID = {"new": "baru", "used": "bekas", "refurbished": "rekondisi", "unknown": "belum diketahui"}
PAY_ID = {"unknown": "belum diketahui", "marketplace_checkout": "checkout marketplace", "bank_transfer": "transfer bank langsung",
          "cod": "bayar di tempat (COD)", "ewallet": "dompet digital langsung", "other": "cara lain"}
MATCH_ID = {"identical": "identik", "equivalent": "setara", "possible": "mungkin cocok", "rejected": "tidak cocok"}
ATTR_ID = {"brand": "merek", "model": "model", "storage": "penyimpanan", "ram": "RAM", "condition": "kondisi"}
STATUS_ID = {"verified": "terbaca di halaman sumber", "unverified": "dari screenshot, belum dapat diverifikasi", "user_provided": "diisi pengguna, belum diverifikasi"}
CATS = set(REQUIRED_ATTRS)
PAY = {"unknown", "marketplace_checkout", "bank_transfer", "cod", "ewallet", "other"}
CLASS_ORDER = {"identical": 0, "equivalent": 1, "possible": 2, "rejected": 3}


def _s(v, n=120):
    v = None if v in (None, "", "unknown", "null") else str(v).strip()[:n]
    return v or None


def fmt(d):
    if d is None:
        return None
    d = Decimal(str(d))
    return str(int(d)) if d == d.to_integral() else str(d)


def rp(d):
    if d is None:
        return "belum diketahui"
    return "Rp " + f"{int(Decimal(str(d))):,}".replace(",", ".")


def _num(d):
    return None if d is None else (float(d) if isinstance(d, Decimal) else d)


def _seen(item, parse, page_text, from_image, from_search=False):
    """A marketplace number/label as {'value','text','status'} or None.
    The value is parsed from the text as shown (e.g. '10RB+ terjual'), never taken from the model's own number.
    status: 'verified' when that text literally appears in the fetched page; 'unverified' when it was only read
    from a screenshot. Text claimed by the model that is not in the page and no screenshot exists -> dropped."""
    t = _s(item.get("text_as_seen") if isinstance(item, dict) else item, 80)
    if not t:
        return None
    v = parse(t)
    if v is None:
        return None
    if page_text and text_present(t, page_text):
        status = "unverified" if from_search else "verified"
    elif from_image:
        status = "unverified"
    else:
        return None
    return {"value": _num(v), "text": t, "status": status}


def _manual_seen(v, parse):
    if v in (None, ""):
        return None
    x = parse(str(v))
    return None if x is None else {"value": _num(x), "text": str(v)[:80], "status": "user_provided"}


PLATFORMS_SEEN = ("Tokopedia", "Shopee", "Lazada", "Blibli", "Bukalapak", "TikTok Shop")


URGENCY_CUES = re.compile(r"\b(?:hari\s+ini|sekarang|segera|buruan|cepat(?:an)?|terakhir|berakhir|habis|sisa\s+\d+|tinggal\s+\d+|"
                          r"\d+\s*(?:jam|menit)|limited|hanya\s+(?:hari|untuk|sampai)|sampai\s+(?:jam|besok|nanti)|dp|transfer|langsung\s+bayar|"
                          r"bayar\s+(?:dulu|sekarang|langsung)|keburu|jangan\s+sampai|kesempatan|now|today|hurry|last\s+chance)\b", re.I)


def is_urgency(x):
    """Only words that push the buyer to pay now count; selling words ('TERLARIS!!!', 'BEST SELLER', 'READY STOCK') do not."""
    return bool(URGENCY_CUES.search(str(x or "")))


def normalize_listing(raw, manual=None, page_text=None, from_image=False, label_text=None, from_search=False):
    raw, manual = raw or {}, manual or {}
    st, ps = raw.get("store") if isinstance(raw.get("store"), dict) else {}, raw.get("product_stats") if isinstance(raw.get("product_stats"), dict) else {}
    seen = lambda item, parse: _seen(item, parse, page_text, from_image, from_search)
    text = lambda v: _s(v, 80)
    store = {"rating": seen(st.get("rating"), parse_rating), "rating_count": seen(st.get("rating_count"), parse_count),
             "sold": seen(st.get("sold"), parse_count), "label": seen(st.get("label"), text), "joined": seen(st.get("joined"), text),
             "location": seen(st.get("location"), text)}
    pstats = {"rating": seen(ps.get("rating"), parse_rating), "review_count": seen(ps.get("review_count"), parse_count), "sold": seen(ps.get("sold"), parse_count)}
    for k, parse in (("store_rating", parse_rating), ("review_count", parse_count), ("sold", parse_count), ("store_label", text)):
        m = _manual_seen(manual.get(k), parse)
        if m:
            {"store_rating": store, "store_label": store}.get(k, pstats)[{"store_rating": "rating", "store_label": "label"}.get(k, k)] = m
    reviews = []
    for r in (raw.get("reviews_sample") or [])[:10]:
        if isinstance(r, dict) and _s(r.get("text"), 300):
            t = _s(r.get("text"), 300)
            if page_text and not text_present(t[:60], page_text) and not from_image:
                continue    # a review the model 'saw' that is not in the page is dropped
            reviews.append({"text": t, "stars": _s(r.get("stars"), 4)})
    p, sel, pr = raw.get("product") or {}, raw.get("seller") or {}, raw.get("price") or {}
    cond = _s(p.get("condition")) or "unknown"
    cat = _s(p.get("category")) or "generic"
    L = {"product": {k: _s(p.get(k)) for k in ("brand", "model", "variant", "storage", "ram")}
                    | {"condition": cond if cond in COND else "unknown", "category": cat if cat in CATS else "generic",
                       "type": _s(p.get("type"), 60), "name": _s(p.get("name"), 160)},
         "search_query": _s(raw.get("search_query"), 100), "broad_query": _s(raw.get("broad_query"), 80),
         "platform_seen": next((x for x in PLATFORMS_SEEN if x.lower() == (_s(raw.get("platform_seen"), 40) or "").lower()), None),
         "price": parse_money(pr.get("amount")), "price_text": _s(pr.get("text_as_seen"), 80),
         "seller": _s(sel.get("display_name")), "seller_claims": [str(x)[:120] for x in (sel.get("claims") or [])][:5],
         "shipping_cost": parse_money(raw.get("shipping_cost")),
         "warranty_return_claims": [str(x)[:120] for x in (raw.get("warranty_return_claims") or [])][:5],
         "payment_requested": raw.get("payment_requested") if raw.get("payment_requested") in PAY else "unknown",
         "urgency_language": [str(x)[:120] for x in (raw.get("urgency_language") or []) if is_urgency(x)][:5],
         "missing_information": [str(x)[:120] for x in (raw.get("missing_information") or [])][:10],
         "readable": raw.get("readable", True) is not False, "product_text": None,
         "store": store, "product_stats": pstats, "reviews_sample": reviews}
    if L["price"] is not None and page_text and not from_image and not price_window(L["price"], page_text):
        L["price"] = None      # a price the model 'read' that is not written in the page/search text is not used (anti-hallucination)
    if manual.get("product"):
        L["product_text"] = _s(manual["product"], 200)
    if manual.get("price") is not None and parse_money(manual["price"]) is not None:
        L["price"] = parse_money(manual["price"])
    if manual.get("seller"):
        L["seller"] = _s(manual["seller"])
    lab = store["label"]
    if lab and lab["status"] == "verified" and not (L["seller"] and text_near(lab["text"], L["seller"], page_text if label_text is None else label_text)):
        # badge words ('Mall', 'Official Store') also appear in site menus: only the badge beside the store name counts
        store["label"] = {**lab, "status": "unverified"} if (from_image or from_search) else None
    return L


def attrs(p):
    return {"brand": p.get("brand"), "model": p.get("model"), "storage": p.get("storage") or p.get("variant"),
            "ram": p.get("ram"), "condition": p.get("condition"), "type": p.get("type")}


def product_label(p, fallback="produk ini"):
    """Short human name: the title as shown, else type + brand + model."""
    if p.get("name"):
        return p["name"]
    return " ".join(x for x in (p.get("type"), p.get("brand"), p.get("model"), p.get("storage") or p.get("variant")) if x) or fallback


MARKET_DOMAINS = ("tokopedia.com", "shopee.co.id", "lazada.co.id", "blibli.com", "bukalapak.com", "zalora.co.id")


def fetch_reason(e):
    """Why a page could not be read, in plain Indonesian."""
    t = str(e)
    m = re.search(r"HTTP (\d{3})", t)
    if m and m.group(1) == "404":
        return "halaman tidak ditemukan (404); periksa kembali tautannya"
    if m and m.group(1) in ("401", "403"):
        return "situs menolak dibaca otomatis atau halaman butuh login"
    if m and m.group(1) == "429":
        return "situs sedang membatasi akses; coba lagi nanti"
    if "not allowed" in t:
        return "alamat ini tidak diizinkan (bukan halaman publik)"
    if "too little readable text" in t or "could not be read" in t:
        return "halaman memakai JavaScript atau butuh login sehingga isinya tidak terbaca"
    if "content type" in t:
        return "tautan bukan halaman web"
    if "timed out" in t.lower() or "Timeout" in t:
        return "situs terlalu lama merespons"
    return "halaman tidak dapat dibuka"


MARKET_HOSTS = {"Tokopedia": "tokopedia.com", "Shopee": "shopee.co.id", "Lazada": "lazada.co.id", "Blibli": "blibli.com", "Bukalapak": "bukalapak.com"}


def listing_key(url):
    """The marketplace's own id of a listing in its link (Shopee i.<shop>.<item>, Lazada -i<id>, Tokopedia /<store>/<slug>)."""
    u = urlsplit(url or "")
    m = re.search(r"i\.(\d+)\.(\d+)", u.path) or re.search(r"^/product/(\d+)/(\d+)", u.path)
    if m:
        return f"shopee:{m.group(1)}.{m.group(2)}"
    m = re.search(r"-i(\d+)(?:-s\d+)?\.html", u.path)
    if m:
        return f"lazada:{m.group(1)}"
    parts = [x for x in u.path.split("/") if x]
    if (u.hostname or "").endswith("tokopedia.com") and len(parts) >= 2:
        return "/" + parts[0] + "/" + re.sub(r"-\d{6,}$", "", parts[1])
    return None


def shop_key(url):
    """The store part of a listing id when the link carries it (Shopee i.<shop>.<item>, Tokopedia /<store>/...)."""
    k = listing_key(url)
    if k and k.startswith("shopee:"):
        return "shopee-shop:" + k.split(":")[1].split(".")[0]
    if k and k.startswith("/"):
        return "tokopedia-shop:" + k.split("/")[1].lower()
    return None


def _norm_words(t):
    return re.sub(r"[^a-z0-9]+", " ", (t or "").lower()).strip()


TITLE_NOISE = {"best", "quality", "terlaris", "termurah", "murah", "promo", "ori", "original", "oryginal", "100", "bisa", "cod", "ready", "stock",
               "stok", "seller", "shopee", "tokopedia", "lazada", "gratis", "ongkir", "free", "termurah!!!", "new", "hot", "sale", "diskon", "garansi", "toko"}


def listing_from_search(ctx, url, hints, src):
    """When a marketplace page cannot be read (Shopee blocks automatic readers), learn about THIS listing from what
    search engines already indexed: results with the same listing id, or whose text quotes the listing title.
    Returns (text for the model, evidence ids, evidence id of the same listing or None), or None when nothing is found.
    Nothing is bypassed: only public search results are used, and every value from them stays 'unverified'."""
    title = hints.get("product")
    if not title:
        return None
    host = MARKET_HOSTS.get(src.get("platform") or "")
    words = title.split()
    # sellers stuff titles with marketing words ('BEST QUALITY 100 ORYGINAL TERLARIS SHOPEE'): they make searches miss the listing
    core = [w for w in re.sub(r"[^\w\s.-]", " ", title).split() if w.lower() not in TITLE_NOISE][:9] or words[:9]
    queries = [(" ".join(words[:12]), {"include_domains": [host]} if host else {})]
    if host:
        # the deeper search finds listings (and the marketplace's own list pages that quote their title and price) that the basic index misses
        queries += [(" ".join(core[:6]), {"include_domains": [host], "depth": "advanced"}), (" ".join(core[:7]) + f" {src['platform']}", {"country": "indonesia"})]
    evs, _errors, _budget = ctx.search_many(queries, k=6)
    key = listing_key(url)
    needle = _norm_words(" ".join(words[:7])) if len(words) >= 4 else None    # a 2-word title would match unrelated listings
    keep, same, seen = [], None, set()
    for e in evs:
        if e["evidence_id"] in seen:
            continue
        seen.add(e["evidence_id"])
        blob = (e.get("title") or "") + " " + ctx.fulltext.get(e["evidence_id"], e["excerpt"])
        is_same = bool(key and listing_key(e["source_url"]) == key)
        if is_same or (needle and needle in _norm_words(blob)):
            keep.append((e, blob))
            if is_same and not same:
                same = e["evidence_id"]
    if not keep:
        return None
    head = [w for w in _norm_words(" ".join(words[:7])).split()][:4]
    near = re.compile(r"[^a-z0-9]+".join(map(re.escape, head)), re.I) if len(head) >= 3 else None

    def around(blob):
        # a marketplace list page quotes many listings: keep the part that starts at THIS listing's title, so its price is the one read
        m = near.search(blob) if near else None
        return blob[max(0, m.start() - 100):m.start() + 800] if m else blob[:900]
    text = "\n".join(f"[Hasil pencarian {'(listing yang sama)' if key and listing_key(e['source_url']) == key else '(menyebut judul listing ini)'}] "
                      f"{around(blob)}" for e, blob in keep[:6])
    return text, [e["evidence_id"] for e, _ in keep[:6]], same


def step_listing(ctx: Ctx):
    inp, images, texts, lim, body_texts = ctx.m["input"], [], [], [], []
    from_search = False
    L_price_unknown = False
    listing_urls = []
    ev_ids = []
    for uid in inp.get("upload_ids", []):
        u = ctx.repo.get_upload(ctx.owner, uid)
        if not u or not os.path.exists(u["path"]):
            raise FetchError("an uploaded screenshot is no longer available")
        with open(u["path"], "rb") as f:
            images.append((u["mime"], f.read()))
        ev_ids.append(ctx.add_evidence(upload_id=uid, source_type="user_screenshot", tier="C_user_generated",
                                       title="Screenshot dari pengguna", limitations=["teks dibaca model; belum diverifikasi"])["evidence_id"])
    url = inp.get("url")
    src = classify_link(url) if url else {"kind": None, "platform": None, "normalized_url": None, "message": None}
    hints = url_hints(url) if url else {}
    url_ev = None
    if url:
        try:
            page = ctx.read_page(url, enrich=src.get("kind") == "marketplace")
            note = ["halaman publik; belum diverifikasi"] + (["dibaca melalui layanan pembaca halaman karena situs tidak bisa dibaca langsung"] if page.via == "reader" else
                                                             ["sebagian isi dibaca melalui layanan pembaca halaman"] if page.via == "direct+reader" else [])
            ev = ctx.add_evidence(source_url=url, source_type="user_url", tier="D_unverified", title=page.title or product_label({"name": hints.get("product")}, src.get("platform") or ""),
                                  excerpt=page.text[:300], limitations=note)
            ctx.fulltext[ev["evidence_id"]] = page.text
            ev_ids.append(ev["evidence_id"])
            url_ev = ev["evidence_id"]
            texts.append(focus_text(page.text, 8000))
            # a marketplace's meta description ('... di Toko X Mall') is SEO text, not the badge on the page
            st_prefix = structured_text(page.structured) if page.structured else ""
            body_texts.append(page.text[len(st_prefix):] if st_prefix and page.text.startswith(st_prefix) else page.text)
        except FetchError as e:
            found = listing_from_search(ctx, url, hints, src) if (src["kind"] == "marketplace" and not images and not inp.get("manual")) else None
            if found:
                snip_text, snip_ids, same_id = found
                from_search = True
                texts.append(f"Judul listing dari tautan: {hints.get('product')}\n{snip_text}")
                ev_ids += snip_ids
                url_ev = same_id
                listing_urls = [ctx.evidence[i]["source_url"] for i in snip_ids if i in ctx.evidence and listing_key(ctx.evidence[i]["source_url"]) == listing_key(url)]
                lim.append(f"Halaman {src['platform']} tidak bisa dibaca langsung ({fetch_reason(e)}), jadi data listing diambil dari hasil mesin pencari "
                           "tentang listing ini. Harga dan angka toko bisa sudah berubah; cek lagi di aplikasi sebelum membayar.")
            elif src["kind"] == "marketplace" and hints.get("product") and not images and not inp.get("manual"):
                # nothing indexed about this listing: still check the product, the market price and other stores from the title
                # in the link, and say clearly that the price and the store data of this listing are unknown
                from_search = True
                texts.append(f"Judul listing dari tautan: {hints.get('product')}")
                L_price_unknown = True
                ev = ctx.add_evidence(source_url=url, source_type="user_url", tier="D_unverified", title=product_label({"name": hints.get("product")}),
                                      excerpt=f"Judul di tautan: {hints.get('product')}", limitations=["halaman tidak dapat dibaca; hanya judul di tautan yang dipakai"])
                ev_ids.append(ev["evidence_id"])
                lim.append(f"Halaman {src['platform']} tidak bisa dibaca langsung ({fetch_reason(e)}) dan listing ini belum ditemukan di mesin pencari, "
                           "jadi harga dan data tokonya belum diketahui. Produk dikenali dari judul di tautan.")
            else:
                lim.append(f"Tautan tidak dapat dibaca otomatis ({fetch_reason(e)}).")
            if not found and not from_search and not images and not inp.get("manual"):
                fields = [{"name": "product", "label": "Nama produk (merek, model, varian)", "value": hints.get("product")}, {"name": "price", "label": "Harga (Rp)"},
                          {"name": "seller", "label": "Nama penjual/toko", "value": hints.get("store")}]
                if src["kind"] == "marketplace":
                    fields += [{"name": "store_rating", "label": "Rating toko (mis. 4,9)"}, {"name": "sold", "label": "Jumlah terjual (mis. 1RB+)"},
                               {"name": "store_label", "label": "Label toko (mis. Mall, Official Store, Star+)"}]
                    msg = (f"Halaman {src['platform']} tidak bisa dibaca otomatis. Unggah screenshot halaman produk yang memperlihatkan harga, "
                           "rating toko, jumlah terjual, dan label toko, atau isi data berikut secara manual.")
                elif src["kind"] == "social":
                    msg = (f"Tautan {src['platform']} biasanya butuh login sehingga tidak bisa dibaca otomatis. "
                           "Unggah screenshot iklan/percakapan, atau isi data produk secara manual.")
                else:
                    msg = "Tautan tidak bisa dibaca otomatis. Unggah screenshot iklan atau isi data produk secara manual."
                raise NeedInput(msg, fields)
    def _listing_llm_tolerant(*a, **k):
        # read from search results / the link title: if the AI service fails, go on with the title in the link
        try:
            return ctx.llm_json(*a, **k)
        except ProviderError:
            lim.append("Layanan AI sedang gangguan saat membaca listing; produk dikenali dari judul di tautan saja.")
            return {}
    raw = {}
    if images or texts:
        stat = '{"text_as_seen":string|null}'
        raw = (_listing_llm_tolerant if from_search else ctx.llm_json)("listing",
                           "Task: read a shopping listing (screenshot images and/or page text). Return JSON: "
                           '{"product":{"name","type","brand","model","variant","storage","ram","condition":"new|used|refurbished|unknown","category":"phone|laptop|generic"},'
                           '"search_query":string,"broad_query":string|null,"platform_seen":string|null,'
                           '"price":{"amount":number|null,"text_as_seen":string|null},"seller":{"display_name":string|null,"claims":[string]},'
                           '"shipping_cost":number|null,"warranty_return_claims":[string],'
                           '"payment_requested":"unknown|marketplace_checkout|bank_transfer|cod|ewallet|other","urgency_language":[string],'
                           f'"store":{{"rating":{stat},"rating_count":{stat},"sold":{stat},"label":{stat},"joined":{stat},"location":{stat}}},'
                           f'"product_stats":{{"rating":{stat},"review_count":{stat},"sold":{stat}}},'
                           '"reviews_sample":[{"text":string,"stars":string|null}],'
                           '"missing_information":[string],"readable":boolean}. Amounts are plain numbers in IDR. Set readable=false if you cannot read the listing. '
                           "store = the SELLER'S STORE (store rating, number of store ratings, store sales/transactions, the platform badge such as "
                           "Mall, Official Store, Star, Star+, Power Merchant, LazMall, the 'joined/bergabung' text, city). product_stats = THIS product only. "
                           "For every text_as_seen copy the characters exactly as displayed (e.g. \"4.9\", \"1,2rb penilaian\", \"10RB+ terjual\", "
                           "\"Bergabung 3 tahun lalu\"); null when it is not visible. Never compute, round or guess these values. "
                           "reviews_sample: at most 10 buyer reviews that are visible, copied verbatim; [] if none. "
                           "How marketplaces show these numbers: Tokopedia store block '<Store> Follow 4.9(9 rb) 190 total barang' = store rating \"4.9\", "
                           "store rating_count \"9 rb\"; product line 'Terjual 3 • bintang 5(2 rating)' = product sold \"Terjual 3\", product rating \"5\", "
                           "review_count \"2 rating\"; badges 'Mall'/'Official Store'/'Power Merchant' appear next to the store name. "
                           "Shopee: '4.8 | 1,2RB Penilaian | 10RB+ Terjual' for the product; store box shows 'Penilaian 12,3RB', 'Bergabung 5 tahun lalu', "
                           "badges 'Star', 'Star+', 'Mall'. Lazada: 'LazMall', 'Penilaian Positif Seller 95%'. Ignore site menus and banners. "
                           "urgency_language = only words that push the buyer to PAY NOW or lose the deal (e.g. 'transfer hari ini juga', "
                           "'promo berakhir 1 jam lagi, langsung bayar', 'stok terakhir, DP sekarang'); ordinary selling words such as "
                           "'terlaris', 'best seller', 'ready stock', 'promo', 'diskon', 'ori 100%' are NOT urgency language; [] when none. "
                           "product.name = the product title as shown. product.type = the KIND of item as a short common Indonesian noun "
                           "(e.g. \"sandal\", \"sepatu lari\", \"HP\", \"laptop\", \"kaos\", \"tas ransel\"); always fill it when you can tell what the item is. "
                           "brand = only a real brand name shown on the listing (not a size, color or seller name). Sizes such as \"UK 30\" or \"42\" go in variant. "
                           "search_query = what an Indonesian shopper would type on Tokopedia/Shopee to find this exact product: kind of item + brand + model "
                           "(+ key variant), 2-6 words, e.g. \"sandal Hero RDM\", \"iPhone 13 128GB\". "
                           "broad_query = 2-5 Indonesian words for the same KIND of item without brand, model, size or seller words, used to learn the "
                           "usual market price (e.g. \"sandal jepit anak laki-laki\", \"HP Android 128GB\", \"kaos polos pria\"). "
                           "platform_seen = the marketplace whose page this is when its name/domain is visible (address bar, logo, 'Jaminan Shopee'), "
                           "one of Tokopedia, Shopee, Lazada, Blibli, Bukalapak, TikTok Shop; null when not visible.",
                           untrusted("\n\n".join(texts) or "(see attached screenshot images)"), images or None)
    L = normalize_listing(raw, inp.get("manual"), page_text="\n".join(texts), from_image=bool(images), label_text="\n".join(body_texts) if body_texts else None,
                          from_search=from_search)
    L["data_source"] = "search" if from_search else ("page" if body_texts else ("screenshot" if images else "manual"))
    if from_search and not L["platform_seen"]:
        L["platform_seen"] = src.get("platform")
    L["source_link"], L["url_evidence_id"], L["listing_urls"] = src, url_ev, listing_urls
    if src["kind"] == "social":
        lim.append(f"Sumber berasal dari {src['platform']}: rating toko, jumlah terjual, dan label toko tidak tersedia, "
                   "sehingga reputasi penjual tidak dapat diverifikasi dari platform.")
    p = L["product"]
    if L["product_text"] and not (p["brand"] or p["model"]):
        parsed = ctx.llm_json("parse_product", 'Split a product description into attributes. Return {"name","type","brand","model","variant","storage","ram","condition":"new|used|refurbished|unknown","category":"phone|laptop|generic","search_query"}. '
                              "type = kind of item as a short Indonesian noun (e.g. sandal, HP, laptop); search_query = 2-6 words a shopper would type on Tokopedia/Shopee.",
                              untrusted(L["product_text"]))
        nq = normalize_listing({"product": parsed, "search_query": parsed.get("search_query")})
        L["product"] = nq["product"] | {k: v for k, v in p.items() if v and k not in ("condition", "category")}
        L["search_query"] = L["search_query"] or nq["search_query"]
        if not (L["product"]["brand"] or L["product"]["model"]):
            L["product"]["model"] = L["product_text"]
        L["product"]["name"] = L["product"]["name"] or L["product_text"]
    p = L["product"]
    L["seller_source"] = None
    if L["seller"]:
        L["seller_source"] = "page" if (body_texts and text_present(L["seller"], "\n".join(body_texts))) else ("manual" if (inp.get("manual") or {}).get("seller") else
                             "screenshot" if images else "search" if from_search else "listing")
    elif hints.get("store"):
        L["seller"], L["seller_source"] = hints["store"], "link"          # store handle in the marketplace link
    if from_search and L["price"] is None and (p["brand"] or p["model"] or p["name"] or hints.get("product")):
        # a marketplace link we could only identify by its title: go on without a price rather than asking the user
        L_price_unknown = True
        p["name"] = p["name"] or hints.get("product")
        L["readable"] = True
        lim.append("Harga listing ini tidak terbaca otomatis; cek harga final di aplikasi sebelum membayar.")
    L["price_unknown"] = L_price_unknown
    if (not (p["brand"] or p["model"] or p["name"])) or (L["price"] is None and not L_price_unknown) or (not L["readable"] and not inp.get("manual")):
        raise NeedInput("Informasi penting belum terbaca jelas. Lengkapi data berikut agar pencarian akurat.",
                        [{"name": "product", "label": "Nama produk (merek, model, varian)", "value": p["name"] or hints.get("product")}, {"name": "price", "label": "Harga (Rp)"},
                         {"name": "seller", "label": "Nama penjual/toko (jika ada)", "value": L["seller"]}])
    L["evidence_ids"], L["limitations"] = ev_ids, lim
    return L


def _field(L, key):
    part, name = key.split(".")
    return (L["store"] if part == "s" else L["product_stats"]).get(name)


def step_reputation(L):
    """Store reputation and review patterns -> indicators (code decides; the model only copied what was displayed).
    Standard: warning signs count even when read from a screenshot or typed by the user (caution is the safe side);
    reassuring signs count only when their numbers were verified on the fetched page."""
    v = lambda key: (_field(L, key) or {}).get("value")
    joined = _field(L, "s.joined")
    found = analyze_reviews(rating=v("p.rating"), review_count=v("p.review_count"), sold=v("p.sold"), reviews=L["reviews_sample"],
                            label=v("s.label"), store_rating=v("s.rating"), store_rating_count=v("s.rating_count"),
                            store_age=store_age_months(joined["text"]) if joined else None, store_sold=v("s.sold"))
    ev = tuple(L["evidence_ids"])
    inds, expl, notes = [], {}, []
    for f in found:
        if f["code"] not in STORE_CATALOG:
            continue
        if f["polarity"] == "positive":
            basis = [_field(L, k) for k in POSITIVE_BASIS.get(f["code"], ())]
            if not basis or any((b or {}).get("status") != "verified" for b in basis) or not L.get("url_evidence_id"):
                notes.append(f"{IND_LABEL[f['code']]}: terlihat, tetapi belum dapat diverifikasi dari halaman sumber sehingga tidak dihitung.")
                continue
            inds.append(Indicator(f["code"], "positive", "low", (L["url_evidence_id"],), 1))
        else:
            inds.append(Indicator(f["code"], "negative", "low", ev, 1))
        expl[f["code"]] = f["detail"]
    st, ps = L["store"], L["product_stats"]
    if L["source_link"]["kind"] != "social" and not any(st.values()) and not any(ps.values()):
        notes.append("Rating toko, jumlah ulasan, jumlah terjual, dan label toko tidak ditemukan di sumber yang dibaca.")
    return inds, expl, notes


def offer_reputation(o, text, merchant=None):
    """Reputation of an alternative from rating/count/sold/label written in ITS OWN evidence text only (anti-hallucination)."""
    seen = {k: _seen(o.get(k), parse, text, False) for k, parse in
            (("store_rating_text", parse_rating), ("rating_count_text", parse_count), ("sold_text", parse_count), ("store_label_text", lambda t: _s(t, 80)))}
    lab = seen["store_label_text"]
    if lab and not (merchant and (text_near(lab["text"], merchant, text) or lab["text"].lower() in merchant.lower())):
        seen["store_label_text"] = None
    val = lambda k: (seen[k] or {}).get("value")
    score = reputation_score(rating=val("store_rating_text"), rating_count=val("rating_count_text"), sold=val("sold_text"), label=val("store_label_text"))
    shown = [x["text"] for x in seen.values() if x]
    claims = [str(x) for x in (o.get("warranty_return_claims") or []) if text_present(str(x)[:60], text)]
    return {"score": None if score is None else round(score, 3), "signals": shown, "rating": val("store_rating_text"),
            "rating_count": val("rating_count_text"), "sold": val("sold_text"), "label": val("store_label_text"), "warranty_verified": bool(claims)}


PLATFORM_NAMES = {"tokopedia", "shopee", "lazada", "blibli", "bukalapak", "zalora", "tiktok shop", "tokopedia.com", "shopee.co.id",
                  "lazada.co.id", "blibli.com", "bukalapak.com", "zalora.co.id"}


def shop_name_from_url(url):
    """Store handle in a Tokopedia link ('/gundalaphone/...' -> 'gundalaphone'); None elsewhere."""
    k = shop_key(url)
    return k.split(":", 1)[1] if k and k.startswith("tokopedia-shop:") else None


def is_product_page(url):
    """A single product page on a marketplace (not a search/category/store home page)."""
    c = classify_link(url)
    if c["kind"] != "marketplace":
        return False
    path = [x for x in urlsplit(url).path.split("/") if x]
    if not path or path[0] in ("find", "search", "p", "discovery", "promo", "help", "catalog", "c", "s", "mall", "official-store", "list", "inspirasi-shopee", "blog"):
        return path and c["platform"] in ("Blibli", "Bukalapak") and path[0] == "p" and len(path) >= 3
    if c["platform"] == "Tokopedia":
        return len(path) >= 2
    if c["platform"] == "Shopee":
        return bool(re.search(r"-i\.\d+\.\d+$", path[-1])) or (len(path) == 3 and path[0] == "product" and path[1].isdigit() and path[2].isdigit())
    if c["platform"] == "Lazada":
        return path[0] == "products"
    return len(path) >= 2


def reader_skipped(url):
    host = (urlsplit(url or "").hostname or "").lower()
    return any(host == h or host.endswith("." + h) for h in READER_SKIP)


def read_many(ctx, urls):
    reader = getattr(ctx.prov, "reader", None)
    urls = [u for u in urls if not reader_skipped(u)]
    if not urls or reader is None or not hasattr(reader, "read_many"):
        return {}
    todo = []
    for u in urls:
        try:
            ctx.spend("fetch", ctx.s.max_fetches)
            todo.append(u)
        except BudgetExceeded:
            break
    try:
        return reader.read_many(todo) if todo else {}
    except Exception:          # the reader is optional; snippets are still used
        return {}


NEWS_DOMAINS = ("liputan6.com", "detik.com", "kompas.com", "kompas.tv", "tribunnews.com", "cnnindonesia.com", "cnbcindonesia.com", "kumparan.com",
                "okezone.com", "sindonews.com", "tempo.co", "idntimes.com", "jpnn.com", "suara.com", "gizmologi.id", "wikipedia.org", "kontan.co.id",
                "bisnis.com", "merdeka.com", "viva.co.id", "antaranews.com", "inews.id", "grid.id", "beritasatu.com", "republika.co.id", "medcom.id",
                "jalantikus.com", "selular.id", "inet.detik.com", "pricebook.co.id", "youtube.com", "tiktok.com", "reddit.com", "kaskus.co.id", "quora.com")
_NEWS_PATH = re.compile(r"/(read|news|berita|artikel|article|blog|review|reviews|tips|tekno|wiki|video|watch|promosi)(/|-|$)|daftar-harga|-vs-|perbandingan", re.I)
_NEWS_TITLE = re.compile(r"\bvs\.?\b|perbandingan|daftar harga|turun harga|harga .{0,40}(turun|naik)|\breview\b|spesifikasi lengkap|cara |tips ", re.I)
_PRODUCT_PATH = re.compile(r"/(product|products|produk|p|item|shop|toko|jual)/|[-/]i\.\d+\.\d+|-p-\d+|\.html$", re.I)
DEAD_PAGE = re.compile(r"tujuanmu nggak ada|halaman tidak ditemukan|page not found|produk tidak ditemukan|produk sudah tidak tersedia|barang tidak tersedia", re.I)


def idr_price_window_any(text):
    return bool(re.search(r"\b(rp|idr)\s?\.?\s?\d", text or "", re.I))


def is_shop_source(url, title=""):
    """A shop or marketplace page can carry a purchase offer; a news article, comparison, review, wiki or video that mentions a price cannot."""
    try:
        u = urlsplit(url or "")
    except ValueError:
        return False
    host = (u.hostname or "").lower()
    if any(host == d or host.endswith("." + d) for d in NEWS_DOMAINS):
        return False
    if _NEWS_PATH.search(u.path or "") or _NEWS_TITLE.search(title or ""):
        return False
    return True


_FOREIGN_TLD = {"uk", "au", "de", "eg", "ca", "us", "sg", "my", "ph", "th", "vn", "in", "nl", "fr", "it", "es", "jp", "kr", "cn", "hk", "tw",
                "nz", "ae", "sa", "za", "ng", "ke", "pk", "br", "mx", "ru", "pl", "se", "ch", "at", "be", "ie", "tr"}
_LOCALE_SEG = re.compile(r"^[a-z]{2}([-_][a-z]{2})?$|^[a-z]{2}_smb_[a-z]{2}$", re.I)


def foreign_source(url):
    """A shop outside Indonesia (country domain or a non-Indonesian locale folder such as apple.com/ca/, klarna.com/de/)."""
    u = urlsplit(url or "")
    host = (u.hostname or "").lower()
    if host.rsplit(".", 1)[-1] in _FOREIGN_TLD:
        return True
    seg = next((x for x in (u.path or "").split("/") if x), "")
    return bool(_LOCALE_SEG.match(seg)) and not seg.lower().startswith("id")


def shop_priority(url):
    """Order for reading pages: marketplace product pages, then shop product pages, then other shop pages; foreign shops last."""
    if is_product_page(url):
        return 0
    if foreign_source(url):
        return 3
    return 1 if _PRODUCT_PATH.search(urlsplit(url).path or "") else 2


def market_reference(ctx, L, evs):
    """Usual price of the same KIND of item (any brand) from search snippets, as rupiah written in each snippet.
    Only a reference for 'is this price unusual?'; never shown as an offer. None when fewer than 3 prices are found."""
    evs = [e for e in evs if is_shop_source(e["source_url"], e.get("title") or "") and not foreign_source(e["source_url"])][:10]
    if not evs:
        return None
    p = L["product"]
    try:
        raw = ctx.llm_json("market_prices",
                           'Task: list the prices of products of the SAME KIND as the reference (any brand), as written in the evidence items. '
                           'Return {"items":[{"evidence_id","name","price":number,"price_text":string}]}. price_text = the price exactly as written (e.g. "Rp35.000"). '
                           "Only new items of the same kind; skip accessories, bundles/grosir packs, used items, and prices not written in rupiah. At most 12 items.",
                           untrusted(f"Reference kind of item: {L.get('broad_query')} (product: {product_label(p)})\n"
                                     f"Evidence items:\n{ctx.evidence_brief(evs, cap=900)}"))
    except ProviderError:
        return None
    prices, ids, seen, items = [], [], set(), []
    for it in (raw.get("items") or [])[:12]:
        ev = ctx.evidence.get(it.get("evidence_id"))
        price = parse_money(it.get("price"))
        if not ev or price is None or price <= 0:
            continue
        if not idr_price_window(price, ctx.fulltext.get(ev["evidence_id"], ev["excerpt"]) + " " + (ev.get("title") or "")):
            continue
        if (ev["evidence_id"], price) in seen:
            continue
        seen.add((ev["evidence_id"], price))
        prices.append(price)
        ids.append(ev["evidence_id"])
        items.append({"name": _s(it.get("name"), 90) or ev.get("title") or domain(ev["source_url"]), "price": price, "url": ev["source_url"],
                      "platform": classify_link(ev["source_url"]).get("platform") or domain(ev["source_url"])})
    if len(prices) < 3:
        return None
    prices.sort()
    if len(prices) >= 6:                       # drop the extremes of a longer list
        prices = prices[1:-1]
    mid = Decimal(str(median(prices)))
    examples = sorted(items, key=lambda x: abs(x["price"] - mid))[:3]
    examples = [{**x, "price": fmt(x["price"])} for x in sorted(examples, key=lambda x: x["price"])]
    return {"query": L.get("broad_query"), "count": len(prices), "examples": examples, "low": fmt(prices[0]), "high": fmt(prices[-1]), "median": fmt(mid),
            "evidence_ids": sorted(set(ids), key=lambda x: int(x[1:])), "_prices": [str(x) for x in prices]}


def search_terms(L):
    p = L["product"]
    q = L.get("search_query") or " ".join(x for x in (p.get("type"), p.get("brand"), p.get("model"), p.get("storage") or p.get("variant")) if x)
    return re.sub(r"\s+", " ", q or product_label(p, "")).strip()[:100]


def step_alternatives(ctx: Ctx, L, query=None):
    """query: other search words chosen by the AI agent (the default terms come from the listing)."""
    p = L["product"]
    base = re.sub(r"\s+", " ", str(query or "")).strip()[:100] or search_terms(L)
    L["search_terms"] = base
    ctx.check_cancelled()
    # three searches at the same time, aimed at Indonesian shops: marketplaces first, then the open web in Indonesia
    broad = L.get("broad_query")
    queries = [(f"{base}", {"include_domains": MARKET_DOMAINS}), (f"jual {base} harga rupiah", {"country": "indonesia"}),
               (f"jual {base} toko resmi garansi indonesia", {"country": "indonesia"})]
    if broad and broad.lower() != base.lower():
        # same KIND of item, any brand: only to learn the usual market price (e.g. is Rp1.000.000 normal for kids' flip-flops?)
        queries.append((f"jual {broad} harga", {"include_domains": MARKET_DOMAINS}))
    groups, errors, budget = ctx.search_many(queries, k=6, grouped=True)
    found = [e for g in groups[:3] for e in g]
    broad_evs = groups[3] if len(groups) > 3 else []
    if budget:
        L["limitations"].append("Batas pencarian misi tercapai sebelum semua sumber diperiksa.")
    if errors:
        L["limitations"].append("Layanan pencarian sedang gangguan; sebagian pencarian alternatif tidak dijalankan.")
    seen, evs = set(), []
    orig_url = ctx.m["input"].get("url") or ""
    orig_path = urlsplit(orig_url).path.rstrip("/")
    orig_key, orig_shop = listing_key(orig_url), shop_key(orig_url)
    skipped_articles = 0
    for e in found:
        if e["evidence_id"] in seen:
            continue
        seen.add(e["evidence_id"])
        if orig_path and (urlsplit(e["source_url"]).path.rstrip("/") == orig_path or (orig_key and listing_key(e["source_url"]) == orig_key)):
            continue                      # the listing being checked (under any title in its link) is not its own alternative
        if orig_shop and shop_key(e["source_url"]) == orig_shop:
            continue                      # another product of the same store is not 'another store'
        if e["source_url"] in L.get("listing_urls", ()):
            continue
        if not is_shop_source(e["source_url"], e.get("title") or ""):
            skipped_articles += 1         # news, comparisons and reviews: a price there is not an offer
            continue
        evs.append(e)
    evs.sort(key=lambda e: shop_priority(e["source_url"]))
    # other shops are read directly; marketplace product pages only render with JavaScript, so the top few are read through
    # the page-reading service (one request) - at the same time
    # product pages (marketplaces and shops' own product pages) go through the page reader in one request - shops often
    # render prices with JavaScript too; other pages are read directly; social posts are left as snippets
    market = [e["source_url"] for e in evs if shop_priority(e["source_url"]) == 0][:4]
    market += [e["source_url"] for e in evs if shop_priority(e["source_url"]) == 1 and classify_link(e["source_url"])["kind"] == "web_store"][:2]
    direct = [e["source_url"] for e in evs if e["source_url"] not in market and classify_link(e["source_url"])["kind"] == "web_store" and shop_priority(e["source_url"]) < 3][:3]
    ctx.check_cancelled()
    with ThreadPoolExecutor(max_workers=3) as ex:
        f_direct = ex.submit(ctx.fetch_many, direct)
        f_market = ex.submit(read_many, ctx, market)
        f_ref = ex.submit(market_reference, ctx, L, broad_evs) if broad_evs else None
        pages = {**f_direct.result(), **f_market.result()}
        ref = f_ref.result() if f_ref else None
        if ref or "market_ref" not in L:      # a second search (agent mode) keeps the reference found earlier
            L["market_ref"] = ref
    dead = set()
    for u, page in pages.items():
        if not isinstance(page, Exception):
            if DEAD_PAGE.search(page.text[:3000]) and not idr_price_window_any(page.text):
                dead.add(ctx.url_ev[u])   # removed listing: the search snippet's old price is not a live offer
                continue
            ctx.fulltext[ctx.url_ev[u]] = focus_text(page.text)
    evs = [e for e in evs if e["evidence_id"] not in dead]
    cands, rejected = [], {}
    reject = lambda why: rejected.__setitem__(why, rejected.get(why, 0) + 1)
    if skipped_articles:
        rejected["sumbernya artikel/berita, bukan toko"] = skipped_articles
    if dead:
        rejected["halaman produknya sudah tidak ada"] = len(dead)
    if evs:
        try:
            raw = ctx.llm_json("offers",
                               'Task: from the evidence items, list explicit purchase offers for the reference product. Return {"offers":[{"evidence_id","merchant","product":{"name","type","brand","model","variant","storage","ram","condition"},'
                               '"price":number,"price_text":string,"shipping_cost":number|null,"availability":"known_available|known_unavailable|unknown","warranty_return_claims":[string],"payment_protection_text":string|null,'
                               '"store_rating_text":string|null,"rating_count_text":string|null,"sold_text":string|null,"store_label_text":string|null}]}. '
                               "condition: \"new\" when the text says baru/new/BNIB/segel/garansi resmi, \"used\" for bekas/second/seken, \"refurbished\" for refurbish/rekondisi, else unknown. "
                               "Only include an offer if it sells the SAME KIND of item as the reference product and its price is explicitly written in that item's text in Indonesian rupiah. "
                               "Skip pages about other kinds of products, news, reviews or listicles. product.type = kind of item as a short Indonesian noun. "
                               "price_text = the price exactly as written (e.g. \"Rp45.000\"). At most 8 offers. "
                               "The *_text fields are copied exactly as written in that item's text (e.g. \"4.9\", \"2,1rb ulasan\", \"500+ terjual\", \"Official Store\"); null when not written there.",
                               untrusted(f"Reference product: {product_label(p)} (kind of item: {p.get('type') or 'unknown'}; brand: {p.get('brand') or 'unknown'}; model: {p.get('model') or 'unknown'})\n"
                                         f"Evidence items:\n{ctx.evidence_brief(evs[:10], cap=2600)}"))
        except ProviderError:
            raw = {}
            L["limitations"].append("Layanan AI sedang gangguan saat membaca penawaran alternatif; alternatif tidak dapat dibandingkan.")
        dedupe = set()
        for o in (raw.get("offers") or [])[:8]:
            ev = ctx.evidence.get(o.get("evidence_id"))
            price = parse_money(o.get("price"))
            if not ev or price is None or price <= 0:
                continue
            if not is_shop_source(ev["source_url"], ev.get("title") or ""):
                reject("sumbernya artikel/berita, bukan toko")
                continue
            esrc = classify_link(ev["source_url"])
            if esrc["kind"] == "marketplace" and not is_product_page(ev["source_url"]):
                reject("halaman daftar/pencarian marketplace, bukan halaman satu toko")
                continue   # a search or category page lists many stores: its price does not belong to one seller
            win = idr_price_window(price, ctx.fulltext.get(ev["evidence_id"], ""))
            if not win:
                reject("harga tidak tertulis dalam rupiah di sumber")
                continue   # price not literally present as rupiah in the evidence: dropped (anti-hallucination, no foreign currency)
            merchant = _s(o.get("merchant")) or domain(ev["source_url"])
            if esrc["kind"] == "marketplace" and merchant.lower() in PLATFORM_NAMES:
                # the platform is not the store: use the store handle in the link, else say plainly that the name is unknown
                merchant = shop_name_from_url(ev["source_url"]) or f"Penjual di {esrc['platform']} (nama toko tidak terbaca)"
            store_id = shop_key(ev["source_url"]) or merchant.lower()
            if (store_id, price) in dedupe or (L["seller"] and merchant.lower() == L["seller"].lower()):
                continue
            dedupe.add((store_id, price))
            ev.update(excerpt=win[:600], confidence="medium", limitations=ev["limitations"] + ["harga tertulis di sumber; keaslian penawaran belum diverifikasi"])
            ctx.repo.add_evidence(ctx.mid, ev["evidence_id"], ev)
            cp = normalize_listing({"product": o.get("product") or {}})["product"]
            m = match_product(attrs(p), attrs(cp), p["category"])
            if m.match_class == "rejected":
                reject("produknya berbeda")
                continue
            ship = parse_money(o.get("shipping_cost"))
            rep = offer_reputation(o, ctx.fulltext.get(ev["evidence_id"], ""), merchant)
            src = esrc
            cands.append({"merchant": merchant, "url": ev["source_url"], "evidence_id": ev["evidence_id"], "price": price, "shipping": ship,
                          "availability": o.get("availability") if o.get("availability") in ("known_available", "known_unavailable") else "unknown",
                          "match": m, "claims": [str(x)[:120] for x in (o.get("warranty_return_claims") or [])][:4], "name": cp.get("name"),
                          "platform": src["platform"] if src["kind"] == "marketplace" else domain(ev["source_url"]),
                          "payment_text": _s(o.get("payment_protection_text"), 160), "rep": rep})
    # prices far from the MARKET (not from the listing being checked, which may itself be the odd one) are probably another product
    if len(cands) >= 3:
        mid_p = Decimal(str(median([c["price"] for c in cands])))
        keep = [c for c in cands if mid_p * Decimal("0.25") <= c["price"] <= mid_p * 4]
    elif L["price"]:
        keep = [c for c in cands if L["price"] * Decimal("0.1") <= c["price"] <= L["price"] * 10]
    else:
        keep = cands
    for _ in range(len(cands) - len(keep)):
        reject("harga terlalu jauh dari harga pasar (kemungkinan produk lain)")
    cands = keep
    cands.sort(key=lambda c: (CLASS_ORDER[c["match"].match_class], c["price"]))
    for i, c in enumerate(cands, 1):
        c["offer_id"] = f"alt{i}"
    return cands, rejected


TRUST_STANDARD = (
    "Assessment standard (follow strictly): "
    "(1) SAME ENTITY: an item counts only if it is clearly about this exact store: same name AND consistent details (platform, city, "
    "contact, store link). Similar names, other branches or other people with that name are different entities; when unsure, leave it out and set resolved=false. "
    "(2) INDEPENDENCE: the seller's own ads, store page, social posts and claims ('100% original', 'amanah', 'terpercaya') are the seller's claims, "
    "not evidence. Several pages copying the same text count as one source. Affiliate lists, SEO 'top 10' pages and generic directories are not evidence of trust. "
    "(3) independent_scam_reports only when an item explicitly describes a concrete bad experience with THIS store (item not sent, fake item, "
    "money taken, account blocked) by a buyer or a news/consumer source. A search result title asking 'penipu?' or a forum question without a report does not count. "
    "A warning published BY the store or brand itself about fraudsters who impersonate it ('waspada penipuan yang mengatasnamakan <store>') "
    "is not a report against the store, and generic scam-awareness articles are not about this store: never use them as negative indicators. "
    "(4) established_store_presence only when the store is visible on at least 2 different sites with consistent identity. "
    "(5) marketplace_buyer_protection_documented / payment_protection_documented=true only when an item shows this offer is paid through a "
    "platform checkout or escrow (rekber); a seller asking for direct bank transfer is the opposite. "
    "(6) A high rating, many followers or a badge alone never proves safety, and one complaint alone never proves fraud. "
    "(7) When evidence is thin or mixed, return fewer indicators, not guesses."
)


def investigate(ctx: Ctx, name, *, n_queries, extra=(), listing=None, price_status=None, price_evs=(), extra_expl=None, protection_hint=None, platform=None):
    """protection_hint: evidence ids showing the offer itself goes through a marketplace checkout (buyer protection),
    used when the public search finds nothing about payment either way."""
    out = {"entity": name, "status": INSUFFICIENT, "reasons": [], "rule_trace": [], "indicators": [], "identity_resolved": False,
           "independent_sources": 0, "payment_protection_documented": None, "evidence_ids": [], "limitations": []}
    inds = list(extra)
    expl = dict(extra_expl or {})
    if not name:
        # no name to search: still classify the signals read from the listing itself (they can only lower the status)
        out["limitations"].append("Nama penjual tidak tersedia, penyelidikan dari sumber publik tidak dapat dilakukan.")
    evs = []
    if name:
        ctx.check_cancelled()
        plat = f" {platform}" if platform else ""
        evs, errors, budget = ctx.search_many([(q, {"country": "indonesia"}) for q in
                                               [f'"{name}"{plat} penipu', f'"{name}"{plat} review ulasan', f'"{name}" toko{plat}'][:n_queries]])
        if budget:
            out["limitations"].append("Batas pencarian misi tercapai; penyelidikan penjual tidak lengkap.")
        if errors:
            out["limitations"].append("Layanan pencarian sedang gangguan; penyelidikan penjual tidak lengkap.")
    uniq = {e["evidence_id"]: e for e in evs}
    raw = {}
    if uniq:
        try:
            raw = ctx.llm_json("trust",
                               "Task: assess public evidence about ONE seller/store. Only use items that clearly concern the SAME entity (same name and consistent details); similar names are different entities. "
                               'Return {"seller_identity":{"resolved":boolean,"same_entity_evidence_ids":[id]},"indicators":[{"code":string,"evidence_ids":[id],"explanation":string}],'
                               '"payment_protection_documented":boolean|null,"payment_protection_evidence_ids":[id]}. '
                               f"Allowed indicator codes: {', '.join(CATALOG)}. {TRUST_STANDARD} "
                               "Explanations: one short neutral sentence in Indonesian that says what the source shows, without calling anyone a scammer.",
                               untrusted(f"Seller name: {name}\nEvidence items:\n{ctx.evidence_brief(list(uniq.values()))}"))
        except ProviderError:
            out["limitations"].append("Layanan AI sedang gangguan saat menilai bukti penjual; penilaian memakai data yang tersedia saja.")
    ident = raw.get("seller_identity") or {}
    same = [i for i in (ident.get("same_entity_evidence_ids") or []) if i in uniq]
    resolved = bool(ident.get("resolved")) and bool(same)
    for it in raw.get("indicators") or []:
        code = it.get("code")
        ev = [i for i in (it.get("evidence_ids") or []) if i in same]   # must concern the resolved entity
        if code not in CATALOG or not ev or not resolved:
            continue
        pol, sev = CATALOG[code]
        inds.append(Indicator(code, pol, sev, tuple(ev), len({domain(uniq[i]["source_url"]) for i in ev})))
        e = str(it.get("explanation") or "")[:240]
        expl[code] = IND_LABEL[code] if (not e or has_banned(e)) else e
    pp = raw.get("payment_protection_documented")
    pp_ids = [i for i in (raw.get("payment_protection_evidence_ids") or []) if i in uniq]
    pp = True if (pp is True and pp_ids) else (False if pp is False else None)
    if pp is None and protection_hint and not any(i.code == "off_platform_payment_requested" for i in inds):
        pp, pp_ids = True, list(protection_hint)
    indep = len({domain(uniq[i]["source_url"]) for i in same})
    res = classify(inds, identity_resolved=resolved, independent_sources=indep, payment_protection_documented=pp,
                   price_plausible={"ok": True, "negative": False}.get(price_status))
    ids = sorted({e for i in inds for e in i.evidence_ids} | set(same) | set(pp_ids), key=lambda x: int(x[1:]))
    ids = [i for i in ids if i in ctx.evidence]
    out.update(status=res.status, reasons=[reason_id(x) for x in res.reasons], rule_trace=res.rule_trace, identity_resolved=resolved, independent_sources=indep,
               payment_protection_documented=pp, evidence_ids=ids, limitations=out["limitations"] + ([] if resolved else ["Identitas penjual belum dapat dipastikan dari sumber publik."]),
               indicators=[{"code": i.code, "polarity": i.polarity, "severity": i.severity, "evidence_ids": list(i.evidence_ids),
                            "independent_sources": i.independent_sources, "label": IND_LABEL[i.code], "explanation": expl.get(i.code, IND_LABEL[i.code])} for i in inds])
    return out


def price_above_market(price, others, factor=Decimal("2.5"), min_comparables=3):
    """Median of comparable prices when the listing costs more than factor x that median, else None."""
    if price is None or len(others) < min_comparables:
        return None
    m = Decimal(str(median(others)))
    return m if price > m * factor else None


def listing_reputation(L):
    """Reputation of the original offer from VERIFIED page numbers only (screenshot/manual values do not raise a score)."""
    v = lambda d: d["value"] if d and d["status"] == "verified" else None
    st, ps = L["store"], L["product_stats"]
    rating, count = (st["rating"], st["rating_count"]) if v(st["rating"]) is not None else (ps["rating"], ps["review_count"])
    s = reputation_score(rating=v(rating), rating_count=v(count), sold=v(ps["sold"]) if v(ps["sold"]) is not None else v(st["sold"]), label=v(st["label"]))
    return None if s is None else round(s, 3)


def _scores(inv, claims):
    cred = {LOWER_RISK: .9, CAUTION: .5, INSUFFICIENT: .25, HIGH_RISK: 0.0}[inv["status"]]
    safe = {True: .9, None: .4, False: .1}[inv["payment_protection_documented"]]
    after = None if not claims else (.8 if len(claims) >= 2 else .5)
    return cred, safe, after


def phase_listing(ctx: Ctx):
    """Read the listing and its store data. Returns (L, (reputation indicators, explanations))."""
    with ctx.task("listing", "Membaca iklan dan mengenali produk"):
        L = step_listing(ctx)
    with ctx.task("reputation", "Menilai reputasi toko dan pola ulasan"):
        rep_inds, rep_expl, rep_notes = step_reputation(L)
        L["reputation_notes"] = rep_notes
    return L, (rep_inds, rep_expl)


def skip_seller(name):
    """'Blibli' or 'Shopee' is the platform, not a store: searching "<platform> penipu" says nothing about this seller."""
    return not name or name.lower() in PLATFORM_NAMES or name.startswith("Penjual di ")


def comparable(cands):
    comp = [c for c in cands if c["match"].match_class == "identical"]
    return comp, {domain(c["url"]) for c in comp}


def alt_job(c, cands):
    """Arguments for investigating one alternative seller (same for the fixed pipeline and the agent's tool)."""
    comp, doms = comparable(cands)
    cps = price_vs_market(c["price"], [x["price"] for x in comp]) if c["match"].match_class == "identical" and len(doms) >= 2 else None
    return dict(n_queries=2, price_status=cps, platform=c["platform"] if classify_link(c["url"])["kind"] == "marketplace" else None)


def run_smart_purchase(ctx: Ctx):
    """Fixed order (also the fallback when the AI agent cannot run)."""
    L, rep = phase_listing(ctx)
    with ctx.task("alternatives", "Mencari produk yang sama di toko lain"):
        cands, rejected = step_alternatives(ctx, L)
    return finish_smart_purchase(ctx, L, rep, cands, rejected)


def finish_smart_purchase(ctx: Ctx, L, rep, cands, rejected, alt_invs=None):
    """Seller check of the listing itself + cost comparison. alt_invs: alternative sellers already checked by the AI agent
    (None = pick the first 3, the fixed pipeline)."""
    inp = ctx.m["input"]
    rep_inds, rep_expl = rep
    with ctx.task("seller", "Memeriksa penjual dari bukti publik"):
        comp = [c for c in cands if c["match"].match_class == "identical"]
        pst, pev = None, []
        doms = {domain(c["url"]) for c in comp}
        if L["price"] is not None and len(doms) >= 2:
            pst = price_vs_market(L["price"], [c["price"] for c in comp])
            pev = [c["evidence_id"] for c in comp]
        extra = []
        if pst == "negative":
            extra.append(Indicator("price_far_below_market", "negative", "medium", tuple(pev), len(doms)))
        same_kind = [c for c in cands if c["match"].match_class in ("identical", "equivalent", "possible")]
        above = price_above_market(L["price"], [c["price"] for c in same_kind])
        ref = L.get("market_ref")
        if above:
            extra.append(Indicator("price_far_above_market", "negative", "low", tuple(L["evidence_ids"]) + tuple(c["evidence_id"] for c in same_kind[:3]), len({domain(c["url"]) for c in same_kind})))
        elif len(same_kind) < 3 and ref and (above := price_above_market(L["price"], [Decimal(x) for x in ref["_prices"]])):
            ref_ids = tuple(ref["evidence_ids"])
            extra.append(Indicator("price_far_above_market", "negative", "low", tuple(L["evidence_ids"]) + ref_ids[:3],
                                   len({domain(ctx.evidence[i]["source_url"]) for i in ref_ids if i in ctx.evidence})))
        if above:
            rep_expl["price_far_above_market"] = (f"Harga {rp(L['price'])} jauh di atas harga produk sejenis di toko lain (harga tengah {rp(above)}). "
                                                  "Bisa jadi harga pancingan atau salah ketik; tanyakan harga final sebelum membayar.")
        if L["payment_requested"] in ("bank_transfer", "ewallet", "other"):
            extra.append(Indicator("off_platform_payment_requested", "negative", "medium", tuple(L["evidence_ids"]), 1))
        if L["urgency_language"]:
            extra.append(Indicator("urgency_pressure_language", "negative", "low", tuple(L["evidence_ids"]), 1))
        extra += rep_inds
        # an offer on a marketplace page paid through that platform's checkout is covered by its buyer protection
        hint = None
        if L["source_link"]["kind"] == "marketplace" and L.get("url_evidence_id") and L["payment_requested"] in ("unknown", "marketplace_checkout"):
            hint = (L["url_evidence_id"],)
        # the original seller and up to 3 alternative sellers are checked at the same time
        jobs, done = {}, set()
        for c in (cands if alt_invs is None else ()):
            if len(jobs) >= 3:
                break
            if c["merchant"] in done or skip_seller(c["merchant"]):
                continue
            done.add(c["merchant"])
            jobs[c["merchant"]] = alt_job(c, cands)
        with ThreadPoolExecutor(max_workers=1 + len(jobs)) as ex:
            f_orig = ex.submit(investigate, ctx, L["seller"], n_queries=3, extra=extra, price_status=pst, extra_expl=rep_expl, protection_hint=hint,
                               platform=L["source_link"].get("platform") if L["source_link"].get("kind") == "marketplace" else None)
            f_alts = {mname: ex.submit(investigate, ctx, mname, **kw) for mname, kw in jobs.items()}
            orig_inv = f_orig.result()
            alt_invs = {**(alt_invs or {}), **{mname: f.result() for mname, f in f_alts.items()}}
        # indicators built in code (not from searches) carry user-provided evidence; keep their ids in the report
        orig_inv["evidence_ids"] = sorted(set(orig_inv["evidence_ids"]) | {e for i in extra for e in i.evidence_ids}, key=lambda x: int(x[1:]))
    with ctx.task("compare", "Menghitung total biaya dan membandingkan penawaran"):
        orig_cost = (calc.total_estimated_cost(L["price"], L["shipping_cost"]) if L["price"] is not None
                     else {"total": None, "is_minimum_estimate": True, "unknown_components": ["price"]})
        offers = [Offer("orig", "identical", orig_inv["status"], orig_cost["total"], "unknown", *_scores(orig_inv, L["warranty_return_claims"]), True, listing_reputation(L))]
        meta = {"orig": {"merchant": L["seller"] or "Penawaran awal", "url": inp.get("url"), "match": None, "cost": orig_cost, "price": L["price"], "shipping": L["shipping_cost"], "inv": orig_inv, "evidence_id": None}}
        for c in cands:
            inv = alt_invs.get(c["merchant"]) or {"status": INSUFFICIENT, "payment_protection_documented": None, "indicators": [], "evidence_ids": [], "limitations": ["Penjual ini belum diperiksa."], "reasons": ["belum diperiksa"], "rule_trace": []}
            cost = calc.total_estimated_cost(c["price"], c["shipping"])
            cr, sf, af = _scores(inv, c["claims"])
            offers.append(Offer(c["offer_id"], c["match"].match_class, inv["status"], cost["total"], c["availability"], cr, sf, af, False, c["rep"]["score"]))
            meta[c["offer_id"]] = {"merchant": c["merchant"], "url": c["url"], "match": c["match"], "cost": cost, "price": c["price"],
                                   "shipping": c["shipping"], "inv": inv, "evidence_id": c["evidence_id"], "claims": c["claims"], "payment_text": c["payment_text"], "rep": c["rep"]}
        ranking = rank_offers(offers, allow_equivalent=bool(inp.get("allow_equivalent")))
        L["comparison"] = build_comparison(ctx, L, cands, orig_inv, orig_cost, meta)
    return L, cands, rejected, orig_inv, meta, ranking




def has_warning_signs(inv):
    """True when the status comes from actual negative signs (not only from proof that is still missing, e.g. payment
    protection or price plausibility not shown): 'Waspada' for missing proof must not drop a store such as an official reseller."""
    return any(t.startswith(("rule3: medium/high", "rule3: >=2 different low", "rule2")) for t in inv.get("rule_trace") or [])


def build_comparison(ctx, L, cands, orig_inv, orig_cost, meta):
    """Cheaper / stronger-quality groups (decided in ventra_core.compare)."""
    vv = lambda d: d["value"] if d and d["status"] == "verified" else None
    st, ps = L["store"], L["product_stats"]
    o_verified = bool(L.get("url_evidence_id")) and any(d and d["status"] == "verified" for d in list(st.values()) + list(ps.values()))
    o_rating, o_count = (vv(st["rating"]), vv(st["rating_count"])) if vv(st["rating"]) is not None else (vv(ps["rating"]), vv(ps["review_count"]))
    original = {"total_cost": orig_cost["total"], "risk_status": orig_inv["status"], "reputation": listing_reputation(L), "rating": o_rating,
                "rating_count": o_count, "sold": vv(ps["sold"]) or vv(st["sold"]), "label_tier": store_label_tier(vv(st["label"]))[0],
                "warranty_return": bool(L["warranty_return_claims"]) and o_verified, "verified": o_verified}
    rows = []
    for c in cands:
        mt, r = meta[c["offer_id"]], c["rep"]
        rows.append({"merchant": c["merchant"], "url": c["url"], "total_cost": mt["cost"]["total"], "match_class": c["match"].match_class,
                     "risk_status": mt["inv"]["status"], "reputation": r["score"], "rating": r["rating"], "rating_count": r["rating_count"],
                     "sold": r["sold"], "label_tier": store_label_tier(r["label"])[0], "label_text": r["label"], "warranty_return": r["warranty_verified"],
                     "verified": bool(r["signals"]) or r["warranty_verified"], "price_in_source": True, "availability": c["availability"],
                     "evidence_ids": [c["evidence_id"]], "differing": [ATTR_ID.get(a, a) for a in c["match"].differing],
                     "shipping_unknown": mt["cost"]["is_minimum_estimate"], "platform": c["platform"], "warning_signs": has_warning_signs(mt["inv"])})
    pct = getattr(ctx.s, "smart_max_premium_pct", 30)
    res = compare_offers(original, rows, max_premium_pct=pct, allow_equivalent=bool(ctx.m["input"].get("allow_equivalent")))
    j = lambda r: {**r, "total_cost": fmt(r["total_cost"]), "diff_rp": fmt(abs(r["diff_rp"])), "diff_sign": "-" if r["diff_rp"] < 0 else "+"}
    others = []
    if original["total_cost"] is None:
        for r in sorted(rows, key=lambda r: r["total_cost"] if r["total_cost"] is not None else Decimal("1e18")):
            if r["match_class"] in ("identical", "equivalent") and r["risk_status"] != "high_risk" and r["total_cost"] is not None:
                others.append({"merchant": r["merchant"], "url": r["url"], "total_cost": fmt(r["total_cost"]), "platform": r["platform"],
                               "match_class": r["match_class"], "rating": r["rating"], "rating_count": r["rating_count"], "sold": r["sold"],
                               "label_text": r["label_text"], "risk_status": r["risk_status"], "evidence_ids": r["evidence_ids"]})
        others = others[:4]
    return {"cheaper": [j(r) for r in res["cheaper"]], "premium": [j(r) for r in res["premium"]], "excluded": res["excluded"],
            "notes": res["notes"], "max_premium_pct": pct, "others": others}


COMP_ID = {"match": "kecocokan produk", "credibility": "bukti tentang penjual", "safety": "keamanan pembayaran",
           "price": "harga", "after_sales": "garansi/retur", "reputation": "reputasi toko di marketplace"}


def score_parts(comp):
    """'kecocokan produk 100% (bobot 25%), ...' - a score is never shown without what it is made of."""
    return ", ".join(f"{COMP_ID[k]} " + ("belum diketahui" if v is None else f"{round(v * 100)}%") + f" (bobot {round(DEFAULT_WEIGHTS[k] * 100)}%)"
                     for k, v in comp.items() if k in COMP_ID)


def build_report(ctx, L, cands, rejected, orig_inv, meta, ranking, summary):
    ts = datetime.now(timezone.utc).isoformat()
    ev_all = sorted(ctx.evidence, key=lambda x: int(x[1:]))
    best = ranking["best_overall"]
    offers_out = []
    for r in ranking["ranked"]:
        mt, o = meta[r.offer.offer_id], r.offer
        m = mt["match"]
        offers_out.append({"offer_id": o.offer_id, "merchant": mt["merchant"], "url": mt["url"], "is_original": o.is_original,
                           "match_class": o.match_class, "matched": m.matched if m else [], "differing": m.differing if m else [], "unknown": m.unknown if m else [],
                           "price": fmt(mt["price"]), "shipping": fmt(mt["shipping"]), "total_cost": fmt(mt["cost"]["total"]),
                           "is_minimum_estimate": mt["cost"]["is_minimum_estimate"], "risk_status": o.risk_status, "risk_label": LABEL[o.risk_status],
                           "eligible": r.eligible, "ineligible_reasons": [reason_id(x) for x in r.reasons], "score": round(r.score, 3), "unknowns": r.unknowns,
                           "components": r.components, "reputation": o.reputation, "store_signals": (mt.get("rep") or {}).get("signals", []),
                           "evidence_id": mt["evidence_id"], "is_best": bool(best and best.offer.offer_id == o.offer_id)})
    P, ev0 = L["product"], L["evidence_ids"]
    C = lambda text, kind, ev=(): {"text": text, "kind": kind, "evidence_ids": list(ev)}
    sign = {"positive": "Sinyal positif: ", "negative": "Perlu diwaspadai: "}
    inv_claims = [C(sign[i["polarity"]] + i["explanation"], "fact" if i["evidence_ids"] else "user_provided", i["evidence_ids"]) for i in orig_inv["indicators"]] or \
                 [C("Tidak ada bukti publik yang cukup untuk menilai penjual ini.", "unknown")]
    unknowns = list(L["missing_information"]) + [x for x in orig_inv["limitations"]] + L["limitations"] + L.get("reputation_notes", [])
    store_claims = []
    for label, d, unit in (("Rating toko", L["store"]["rating"], ""), ("Jumlah penilaian toko", L["store"]["rating_count"], ""), ("Toko terjual/transaksi", L["store"]["sold"], ""),
                           ("Label toko", L["store"]["label"], ""), ("Bergabung", L["store"]["joined"], ""), ("Lokasi toko", L["store"]["location"], ""),
                           ("Rating produk", L["product_stats"]["rating"], ""), ("Jumlah ulasan produk", L["product_stats"]["review_count"], ""), ("Produk terjual", L["product_stats"]["sold"], "")):
        if d:
            verified = d["status"] == "verified" and L.get("url_evidence_id")
            store_claims.append(C(f"{label}: {d['text']} ({status_text(L, d['status'], STATUS_ID)})", "fact" if verified else "user_provided",
                                  [L["url_evidence_id"]] if verified else ev0))
    for why, n in (rejected or {}).items():
        unknowns.append(f"{n} hasil pencarian diabaikan: {why}.")
    if not cands:
        unknowns.append("Tidak ditemukan penawaran alternatif yang harganya tertulis jelas di sumber.")
    if any(o["is_minimum_estimate"] for o in offers_out):
        unknowns.append("Ongkos kirim/biaya lain belum diketahui untuk sebagian penawaran; total biaya adalah estimasi minimum.")
    cheapest, safest = ranking.get("lowest_price"), ranking.get("safest")
    prem = ranking.get("price_premium_of_best_vs_cheapest")
    alt_lines = [C(f"{meta[c['offer_id']]['merchant']}: {rp(c['price'])} ({MATCH_ID[c['match'].match_class]})" + (f"; data toko: {', '.join(c['rep']['signals'])}" if c["rep"]["signals"] else ""), "fact", [c["evidence_id"]]) for c in cands] or [C("Belum ada alternatif yang ditemukan.", "unknown")]
    sections = [
        (1, "Ringkasan Eksekutif", [C(summary, "estimate" if orig_inv["evidence_ids"] or cands else "unknown", ev_all[:6] if (orig_inv["evidence_ids"] or cands) else [])]),
        (2, "Informasi Penawaran Awal", ([C(f"Harga yang tertera: {rp(L['price'])}" + (f" (tertulis: {L['price_text']})" if L["price_text"] else ""), "user_provided", ev0),
                                          C(f"Penjual: {L['seller'] or 'tidak diketahui'}", "user_provided" if L["seller"] else "unknown", ev0 if L["seller"] else []),
                                          C(f"Penjual mencantumkan {len(L['seller_claims'])} klaim tentang dirinya; semuanya tidak diverifikasi (lihat daftar klaim penjual).", "user_provided", ev0)] if L["seller_claims"] else
                                         [C(f"Harga yang tertera: {rp(L['price'])}", "user_provided", ev0), C(f"Penjual: {L['seller'] or 'tidak diketahui'}", "user_provided" if L["seller"] else "unknown", ev0 if L["seller"] else [])])
            + (store_claims or [C("Data toko (rating, ulasan, terjual, label) tidak ditemukan di sumber.", "unknown")])),
        (3, "Identifikasi Produk", [C(f"Merek/model/varian: {', '.join(str(v) for k, v in P.items() if v and k in ('brand', 'model', 'variant', 'storage', 'ram')) or 'belum jelas'}; kondisi: {COND_ID.get(P['condition'], P['condition'])}", "user_provided", ev0)]),
        (4, "Investigasi Penjual", inv_claims),
        (5, "Klasifikasi Risiko", [C(f"Status: {LABEL[orig_inv['status']]}. Dasar: {'; '.join(orig_inv['reasons'])}", "fact" if orig_inv["evidence_ids"] else "unknown", orig_inv["evidence_ids"])]),
        (6, "Bukti dan Temuan", [C(f"{len(ev_all)} sumber dikumpulkan dalam misi ini (lihat daftar di bagian 16).", "fact", ev_all[:1])] if ev_all else [C("Tidak ada sumber yang terkumpul.", "unknown")]),
        (7, "Daftar Produk Alternatif", alt_lines),
        (8, "Perbandingan Kecocokan Produk", [C(f"{o['merchant']}: {MATCH_ID.get(o['match_class'], o['match_class'])}; sama: {', '.join(ATTR_ID.get(a, a) for a in o['matched']) or '-'}; beda: {', '.join(ATTR_ID.get(a, a) for a in o['differing']) or '-'}; belum diketahui: {', '.join(ATTR_ID.get(a, a) for a in o['unknown']) or '-'}", "fact", [o["evidence_id"]]) for o in offers_out if not o["is_original"] and o["evidence_id"]] or [C("Tidak ada alternatif untuk dibandingkan.", "unknown")]),
        (9, "Perbandingan Harga", [C(f"{o['merchant']}: total {rp(o['total_cost'])}" + (" (estimasi minimum)" if o["is_minimum_estimate"] else ""), "fact" if o["evidence_id"] else "user_provided", [o["evidence_id"]] if o["evidence_id"] else ev0) for o in offers_out]),
        (10, "Perbandingan Kredibilitas Penjual", [C(f"{o['merchant']}: {o['risk_label']}", "fact" if meta[o["offer_id"]]["inv"]["evidence_ids"] else "unknown", meta[o["offer_id"]]["inv"]["evidence_ids"]) for o in offers_out]),
        (11, "Pembayaran dan Perlindungan Pembeli", [C(f"Metode pembayaran diminta penjual awal: {PAY_ID.get(L['payment_requested'], L['payment_requested'])}", "user_provided" if L["payment_requested"] != "unknown" else "unknown", ev0 if L["payment_requested"] != "unknown" else []),
                                                     C({True: "Perlindungan pembeli platform terdokumentasi.", None: "Perlindungan pembeli belum dapat dipastikan.", False: "Tidak ada perlindungan pembeli yang terdokumentasi."}[orig_inv["payment_protection_documented"]],
                                                       "fact" if orig_inv["payment_protection_documented"] else "unknown", orig_inv["evidence_ids"] if orig_inv["payment_protection_documented"] else [])]),
        (12, "Pengiriman, Garansi, dan Retur", [C(f"{o['merchant']}: ongkir {rp(o['shipping']) if o['shipping'] is not None else 'belum diketahui'}; garansi/retur: {'; '.join(meta[o['offer_id']].get('claims', L['warranty_return_claims'] if o['is_original'] else [])) or 'belum diketahui'}",
                                                  "fact" if o["evidence_id"] else "user_provided", [o["evidence_id"]] if o["evidence_id"] else ev0) for o in offers_out]),
        (13, "Rekomendasi Penawaran Terbaik", [C("Harga penawaran awal belum diketahui, jadi belum ada rekomendasi penawaran terbaik. Bandingkan harga final di aplikasi dengan daftar toko lain di laporan ini.", "unknown")]
         if L.get("price_unknown") else [C(f"Pilihan terbaik: {meta[best.offer.offer_id]['merchant']} dengan total {rp(best.offer.total_cost)} (status {LABEL[best.offer.risk_status]}).", "estimate", ([meta[best.offer.offer_id]["evidence_id"]] if meta[best.offer.offer_id]["evidence_id"] else ev0) or ev_all[:1])]
         if best else [C("Tidak ada penawaran yang layak direkomendasikan. Jangan lanjutkan pembayaran sebelum ada bukti tambahan.", "unknown")]),
        (14, "Alasan Rekomendasi", [C("Tidak ada rekomendasi karena harga penawaran awal belum diketahui.", "unknown")] if L.get("price_unknown") else ([C(f"Nilai tertinggi dari gabungan: {score_parts(best.components)}.", "estimate", ev_all[:1])] +
                                    ([C(f"Selisih harga dibanding pilihan termurah yang layak: {rp(prem)}.", "estimate", ev_all[:1])] if prem and prem > 0 else []) if best else [C("Tidak ada penawaran yang lolos syarat kecocokan dan risiko.", "unknown")])),
        (15, "Batasan dan Hal yang Belum Diketahui", [C(u, "unknown") for u in unknowns] or [C("Tidak ada batasan tambahan yang tercatat.", "unknown")]),
        (16, "Sumber dan Waktu Pengecekan", [C(f"Terakhir dicek: {ts}", "fact", ev_all[:1])] if ev_all else [C(f"Terakhir dicek: {ts}", "unknown")]),
    ]
    return {"type": "smart_purchase", "generated_at": ts, "summary": summary, "disclaimer": DISCLAIMER,
            "risk": {"status": orig_inv["status"], "label": LABEL[orig_inv["status"]], "reasons": orig_inv["reasons"], "rule_trace": orig_inv["rule_trace"],
                     "evidence_ids": orig_inv["evidence_ids"], "indicators": orig_inv["indicators"]},
            "seller_claims": L["seller_claims"], "offers": offers_out, "sections": [{"n": n, "title": t, "claims": c} for n, t, c in sections],
            "layout_version": 2, "comparison": L.get("comparison"), "source_link": L.get("source_link"),
            "simple": build_simple(L, orig_inv, rejected, ev0),
            "evidence": [ctx.evidence[i] for i in ev_all]}


HEADLINE = {
    LOWER_RISK: ("Tidak ditemukan tanda bahaya serius",
                 "Dari sumber yang kami periksa, penjual ini punya jejak yang konsisten dan pembayarannya terlindungi. "
                 "Tetap ikuti langkah aman di bawah, karena tidak ada pemeriksaan yang sempurna."),
    CAUTION: ("Boleh dipertimbangkan, tapi hati-hati",
              "Kami menemukan beberapa hal yang belum jelas atau perlu diwaspadai. Baca poin-poin di bawah sebelum membayar."),
    HIGH_RISK: ("Sebaiknya jangan bayar dulu",
                "Kami menemukan tanda bahaya serius dari beberapa sumber. Pertimbangkan membeli dari toko lain yang lebih jelas."),
    INSUFFICIENT: ("Belum cukup data untuk menilai penjual ini",
                   "Kami belum menemukan cukup informasi tentang penjual ini di internet. Ini bukan berarti penjualnya buruk, "
                   "tetapi Anda perlu lebih berhati-hati dan memakai cara bayar yang terlindungi."),
}
FACT_ROWS = (("Nama toko", None), ("Rating toko", "s.rating"), ("Jumlah penilaian toko", "s.rating_count"), ("Label toko", "s.label"),
             ("Toko terjual", "s.sold"), ("Bergabung", "s.joined"), ("Lokasi", "s.location"), ("Rating produk", "p.rating"),
             ("Jumlah ulasan produk", "p.review_count"), ("Produk terjual", "p.sold"))
SELLER_SOURCE = {"page": "Terbaca dari halaman toko", "link": "Dari tautan (belum dicek)", "screenshot": "Dari screenshot (belum dicek)",
                 "search": "Dari hasil pencarian (belum dicek)", "manual": "Diisi Anda (belum dicek)", "listing": "Dari iklan (belum dicek)"}
SIMPLE_STATUS = {"verified": "Terbaca dari halaman toko", "unverified": "Dari screenshot (belum dicek)", "user_provided": "Diisi Anda (belum dicek)"}


def status_text(L, status, table):
    if status == "unverified" and L.get("data_source") == "search":
        return "Dari hasil pencarian (belum dicek)" if table is SIMPLE_STATUS else "dari hasil mesin pencari, belum dapat diverifikasi"
    return table[status]


def safety_tips(L, status):
    src = L.get("source_link") or {}
    plat = src.get("platform") if src.get("kind") == "marketplace" else None
    if not src.get("kind") and L.get("platform_seen"):
        src, plat = {"kind": "marketplace"}, L["platform_seen"]   # a screenshot of a marketplace page: marketplace advice applies
    tips = []
    if status == HIGH_RISK:
        tips.append("Tunda pembayaran. Jika sudah terlanjur transfer, segera hubungi bank Anda dan simpan semua bukti.")
    if L["payment_requested"] in ("bank_transfer", "ewallet", "other"):
        tips.append("Penjual meminta pembayaran langsung (di luar aplikasi). Pembayaran seperti ini tidak dilindungi jika barang tidak dikirim.")
    if src.get("kind") == "marketplace":
        tips += [f"Bayar hanya lewat tombol beli/checkout resmi {plat}, jangan transfer langsung ke rekening penjual.",
                 "Jangan mau diajak pindah ke WhatsApp atau chat lain untuk bertransaksi.",
                 "Cek lagi varian (ukuran, warna, kapasitas) sebelum checkout.",
                 "Baca kebijakan retur dan garansi di halaman produk.",
                 "Rekam video saat membuka paket, sebagai bukti jika ada masalah."]
        if not any(L["store"].values()):
            tips.append(f"Data toko tidak terbaca otomatis. Sebelum membayar, buka halaman toko di aplikasi {plat} dan cek sendiri: "
                        "rating toko, jumlah penilaian, jumlah terjual, dan sudah berapa lama toko bergabung.")
    else:
        tips += ["Minta foto atau video produk terbaru dengan tulisan nama Anda dan tanggal hari ini.",
                 "Cek nomor rekening atau nomor HP penjual di cekrekening.id sebelum transfer.",
                 "Utamakan COD, rekening bersama (rekber) tepercaya, atau checkout di marketplace.",
                 "Jangan transfer DP hanya karena didesak \"stok terakhir\" atau \"promo hari ini\".",
                 "Simpan semua bukti percakapan dan pembayaran."]
    return tips


def build_simple(L, orig_inv, rejected, ev0):
    """Plain-language summary for non-experts, built from structured data in code (no model text except indicator explanations
    that already passed has_banned)."""
    status = orig_inv["status"]
    head, meaning = HEADLINE[status]
    facts = []
    for label, key in FACT_ROWS:
        if key is None:
            ss = L.get("seller_source")
            facts.append({"label": label, "value": L["seller"] or "Tidak ditemukan",
                          "status": ("verified" if ss == "page" and L.get("url_evidence_id") else "user_provided") if L["seller"] else "not_found",
                          "status_text": SELLER_SOURCE.get(ss, "Dari iklan") if L["seller"] else "Tidak ditemukan"})
            continue
        d = _field(L, key)
        facts.append({"label": label, "value": d["text"] if d else "Tidak ditemukan", "status": d["status"] if d else "not_found",
                      "status_text": status_text(L, d["status"], SIMPLE_STATUS) if d else "Tidak ditemukan"})
    good = [i["explanation"] for i in orig_inv["indicators"] if i["polarity"] == "positive"]
    if orig_inv["payment_protection_documented"] is True:
        good.append("Pembayaran lewat platform (dana ditahan platform sampai barang diterima).")
    watch = [i["explanation"] for i in orig_inv["indicators"] if i["polarity"] == "negative"]
    if status == INSUFFICIENT:
        watch.append("Informasi tentang penjual ini di internet masih sedikit, jadi belum bisa dinilai dengan yakin.")
    if not orig_inv["payment_protection_documented"] and status != HIGH_RISK:
        watch.append("Belum terlihat bahwa pembayaran ini dilindungi oleh platform.")
    if (L.get("source_link") or {}).get("kind") == "social":
        watch.append("Iklan dari media sosial tidak punya rating toko atau jumlah terjual yang bisa dicek.")
    if L.get("price_unknown"):
        watch.insert(0, "Harga listing ini tidak terbaca otomatis. Cek harga final di aplikasi, lalu bandingkan dengan harga pasar di bawah.")
    watch += [n for n in L.get("reputation_notes", []) if "tidak dihitung" in n]
    ignored = sum((rejected or {}).values())
    src = L.get("source_link") or {}
    return {"status": status, "label": LABEL[status], "headline": head, "meaning": meaning,
            "reasons": orig_inv["reasons"],
            "product": {"name": product_label(L["product"]), "price": fmt(L["price"]), "seller": L["seller"],
                        "platform": src.get("platform") or L.get("platform_seen"),
                        "from_search": L.get("data_source") == "search",   # the page itself could not be read: store data is likely missing
                        "source": ("Tautan " + src["platform"] + (" (dibaca dari hasil pencarian)" if L.get("data_source") == "search" else "")) if src.get("platform") else
                                  (("Screenshot" + (f" halaman {L['platform_seen']}" if L.get("platform_seen") else "")) if ev0 else "Data yang Anda isi")},
            "market": {k: v for k, v in L["market_ref"].items() if not k.startswith("_")} if L.get("market_ref") else None,
            "facts": facts, "good": [g for g in good if not has_banned(g)][:6], "watch": [w for w in watch if not has_banned(w)][:8],
            "searched_for": L.get("search_terms"), "ignored_results": ignored,
            "ignored_reasons": [f"{n} karena {why}" for why, n in (rejected or {}).items()],
            "tips": safety_tips(L, status)}


def make_summary(ctx, orig_inv, meta, ranking, n_alts, comparison=None):
    best = ranking["best_overall"]
    comp = comparison or {}
    pick = lambda rows: [{"store": r["merchant"], "total_price": rp(r["total_cost"]), "difference": ("hemat " if r["diff_sign"] == "-" else "lebih mahal ") + rp(r["diff_rp"])}
                         for r in rows[:2]]
    facts = {"risk_status_original_offer": LABEL[orig_inv["status"]], "risk_reasons": orig_inv["reasons"], "alternatives_found": n_alts,
             "original_offer_price": rp(meta["orig"]["cost"]["total"]) if meta["orig"]["cost"]["total"] is not None else None,
             "cheaper_with_comparable_seller": pick(comp.get("cheaper") or []), "more_expensive_but_stronger": pick(comp.get("premium") or [])}
    ch = (comp.get("cheaper") or [None])[0]
    fallback = (f"Penawaran awal berstatus {LABEL[orig_inv['status']]} berdasarkan bukti publik yang ditemukan. Ditemukan {n_alts} penawaran lain. " +
                (f"Pilihan lebih murah dengan penjual sebanding: {ch['merchant']} (total {rp(ch['total_cost'])})." if ch else
                 "Belum ditemukan pilihan lebih murah dengan penjual sebanding; bayar hanya lewat cara yang terlindungi."))
    try:
        raw = ctx.llm_json("summary", 'Write a 3-4 sentence neutral summary in simple everyday Indonesian for a non-technical shopper, using ONLY the facts JSON. Write prices exactly as given (e.g. "Rp 6.107.500"); never write "IDR" or raw numbers. Use "penjual"/"toko" (not "merchant"), "penawaran" (not "offer"), and no other English words. Never say a seller is safe, verified, guaranteed, or a scammer. Return {"summary": string}.',
                           untrusted(json.dumps(facts, ensure_ascii=False)))
        t = str(raw.get("summary") or "").strip()
        if 40 <= len(t) <= 900 and not has_banned(t):
            return t
    except Exception:
        pass
    return fallback
