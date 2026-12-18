"""Recognise where a pasted shopping link comes from. Pure functions (no network) so they are easy to test.

kind:
  marketplace  - a marketplace whose product/store pages normally show ratings, sales and store labels
  social       - social media / chat links: ratings, sales and store labels are usually not available
  web_store    - any other public website (own web shop, classifieds, ...)
  unsupported  - not a usable public web link
"""
import ipaddress
import re
from urllib.parse import parse_qsl, unquote, urlencode, urlsplit, urlunsplit

# host suffix -> platform name shown to the user
MARKETPLACES = {
    "shopee.co.id": "Shopee", "shope.ee": "Shopee", "shp.ee": "Shopee",
    "tokopedia.com": "Tokopedia", "tokopedia.link": "Tokopedia", "tk.tokopedia.com": "Tokopedia",
    "vt.tokopedia.com": "TikTok Shop", "shop.tiktok.com": "TikTok Shop", "shop-id.tiktok.com": "TikTok Shop",
    "lazada.co.id": "Lazada", "lzd.co": "Lazada",
    "blibli.com": "Blibli", "bukalapak.com": "Bukalapak", "zalora.co.id": "Zalora",
    "jd.id": "JD.ID", "bhinneka.com": "Bhinneka", "elevenia.co.id": "Elevenia",
}
SOCIAL = {
    "facebook.com": "Facebook", "fb.com": "Facebook", "fb.me": "Facebook", "fb.watch": "Facebook",
    "instagram.com": "Instagram", "instagr.am": "Instagram",
    "wa.me": "WhatsApp", "whatsapp.com": "WhatsApp",
    "tiktok.com": "TikTok", "vt.tiktok.com": "TikTok", "vm.tiktok.com": "TikTok",
    "twitter.com": "X (Twitter)", "x.com": "X (Twitter)", "t.me": "Telegram", "telegram.me": "Telegram",
    "threads.net": "Threads", "line.me": "LINE",
}
# query parameters that only track the visitor; product ids are never in this list
TRACKING = {"spm", "sp_atk", "xptdk", "smtt", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
            "fbclid", "gclid", "igshid", "igsh", "mibextid", "af_click_lookback", "af_reengagement_window", "is_from_signup",
            "extParam", "src", "trkid", "trkinfo", "whid", "_branch_match_id", "_branch_referrer", "share_id", "share_app_id"}

KIND_LABEL = {"marketplace": "Marketplace", "social": "Media sosial / chat", "web_store": "Situs web", "unsupported": "Tidak didukung"}


def _match(host, table):
    for suffix, name in sorted(table.items(), key=lambda kv: -len(kv[0])):   # longest suffix first (vt.tokopedia.com before tokopedia.com)
        if host == suffix or host.endswith("." + suffix):
            return name
    return None


def _strip_tracking(p):
    q = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if k not in TRACKING and not k.startswith("utm_")]
    return urlunsplit((p.scheme, p.netloc, p.path, urlencode(q), ""))


def classify_link(url: str) -> dict:
    """Returns {"kind", "platform", "normalized_url", "message"}. message explains an unsupported link in Indonesian."""
    raw = (url or "").strip()
    out = {"kind": "unsupported", "platform": None, "normalized_url": raw, "message": None}
    try:
        p = urlsplit(raw)
    except ValueError:
        out["message"] = "Format tautan tidak dikenali."
        return out
    if p.scheme not in ("http", "https"):
        out["message"] = "Tautan harus diawali http:// atau https://."
        return out
    host = (p.hostname or "").lower().rstrip(".")
    if not host:
        out["message"] = "Tautan tidak memiliki alamat situs."
        return out
    try:
        ipaddress.ip_address(host)
        out["message"] = "Tautan berupa alamat IP tidak didukung; gunakan tautan halaman toko atau produk."
        return out
    except ValueError:
        pass
    if host == "localhost" or "." not in host or host.endswith((".local", ".internal", ".localhost")):
        out["message"] = "Tautan ini bukan halaman publik."
        return out
    if host.startswith("www."):
        host = host[4:]
    out["normalized_url"] = _strip_tracking(p)
    name = _match(host, MARKETPLACES)
    if name:
        return out | {"kind": "marketplace", "platform": name}
    name = _match(host, SOCIAL)
    if name:
        return out | {"kind": "social", "platform": name}
    return out | {"kind": "web_store", "platform": host}


_STOP_PATH = {"p", "product", "products", "item", "items", "i", "shop", "store", "toko", "dp", "view"}


def _words(slug):
    s = re.sub(r"[-_+]+", " ", unquote(slug or "")).strip()
    s = re.sub(r"\s+\d{6,}$", "", s)                  # trailing product id
    s = re.sub(r"\s+", " ", s)
    return s if len(re.sub(r"[^A-Za-z]", "", s)) >= 3 else None


def url_hints(url: str) -> dict:
    """Store and product names that marketplaces put in the link itself, e.g.
    tokopedia.com/<store>/<product-name-123>, shopee.co.id/<Product-Name>-i.<shop>.<item>, lazada.co.id/products/<name>-i123.html.
    Only a hint for the user to confirm: never treated as verified data."""
    c = classify_link(url)
    out = {"platform": c["platform"], "store": None, "product": None}
    if c["kind"] != "marketplace":
        return out
    p = urlsplit(c["normalized_url"])
    parts = [x for x in p.path.split("/") if x]
    host = (p.hostname or "").lower()
    if host.endswith("tokopedia.com") and len(parts) >= 2 and parts[0] not in _STOP_PATH and not host.startswith(("vt.", "tk.")):
        out["store"], out["product"] = _words(parts[0]), _words(parts[1])
    elif host.endswith("shopee.co.id") and parts:
        m = re.match(r"(.+)-i\.\d+\.\d+$", parts[-1])
        if m:
            out["product"] = _words(m.group(1))
    elif host.endswith("lazada.co.id") and len(parts) >= 2 and parts[0] == "products":
        out["product"] = _words(re.sub(r"-i\d+(-s\d+)?\.html$", "", parts[1]))
    elif host.endswith(("blibli.com", "bukalapak.com")) and len(parts) >= 3 and parts[0] == "p":
        out["product"] = _words(parts[-2] if host.endswith("blibli.com") else parts[-1])
    return out
