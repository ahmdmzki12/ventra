"""Cheaper / stronger-quality alternatives. Pure functions; every decision is made here, never by the model.

A candidate only enters a group when it passes all gates:
  same product (identical; 'equivalent' only when allowed, and then marked as such), not high risk, not known unavailable,
  price written in the source as rupiah, and not suspiciously far below the market.
cheaper : costs less than the original, risk status the same or better, reputation not clearly worse.
premium : costs more (at most max_premium_pct more) and beats the original on >= 2 VERIFIED quality signals.
Unverified signals (screenshot / typed by the user) never count as an advantage.
Thresholds are defaults to be calibrated; they are not validated."""
from decimal import Decimal
from statistics import median

from .reviews import bayes_rating

RISK_RANK = {"high_risk": 0, "insufficient_information": 1, "caution": 1, "lower_risk": 2}
MARKET_FLOOR = Decimal("0.7")          # below 70% of the median of comparable prices = too good to be true
REPUTATION_SLACK = 0.10                 # 'cheaper' may not be clearly worse on reputation
MAX_PER_GROUP = 3


def _n(x):
    """1200 -> '1.200' (Indonesian thousands separator)."""
    return f"{int(x):,}".replace(",", ".")


def _pct(diff, base):
    return None if not base else float((Decimal(diff) / Decimal(base) * 100).quantize(Decimal("0.1")))


def _advantages(c, o):
    """Verified quality signals where candidate c is clearly better than original o. Returns [(code, text)]."""
    adv = []
    if not c.get("verified"):
        return adv
    if RISK_RANK.get(c.get("risk_status"), 1) > RISK_RANK.get(o.get("risk_status"), 1):
        adv.append(("risk", "Status penilaian penjual lebih baik"))
    lt_c, lt_o = c.get("label_tier"), o.get("label_tier") if o.get("verified") else None
    if lt_c is not None and lt_c > (lt_o or 0):
        adv.append(("label", f"Label toko lebih tinggi ({c.get('label_text') or 'label resmi'})"))
    br_c = bayes_rating(c.get("rating"), c.get("rating_count")) if c.get("rating") is not None else None
    br_o = bayes_rating(o.get("rating"), o.get("rating_count")) if (o.get("verified") and o.get("rating") is not None) else None
    n_c, n_o = c.get("rating_count") or 0, (o.get("rating_count") or 0) if o.get("verified") else 0
    if br_c is not None and (br_o is None or br_c >= br_o + 0.2) and (n_c >= max(2 * n_o, 100)):
        adv.append(("rating", f"Rating lebih kuat ({str(c['rating']).replace('.', ',')} dari {_n(n_c)} penilaian)"))
    s_c, s_o = c.get("sold") or 0, (o.get("sold") or 0) if o.get("verified") else 0
    if s_c and s_c >= max(2 * s_o, 50):
        adv.append(("sold", f"Lebih banyak terjual ({_n(s_c)}+)"))
    if c.get("warranty_return") and not (o.get("warranty_return") and o.get("verified")):
        adv.append(("warranty", "Garansi/retur resmi tertulis jelas"))
    return adv


def _drawbacks(c, o, diff):
    d = []
    if diff > 0:
        d.append("Harga lebih mahal")
    if c.get("match_class") == "equivalent":
        d.append("Setara, bukan identik" + (f" (beda: {', '.join(c['differing'])})" if c.get("differing") else ""))
    if c.get("shipping_unknown"):
        d.append("Ongkos kirim belum diketahui")
    if c.get("risk_status") in ("insufficient_information", "caution"):
        d.append("Ada hal yang perlu diwaspadai pada penjual ini" if c["risk_status"] == "caution" and c.get("warning_signs", True)
                 else "Penjual belum dapat dinilai sepenuhnya dari sumber publik")
    return d


def compare_offers(original, candidates, *, max_premium_pct=30, allow_equivalent=False):
    """original / candidates: dicts with total_cost (Decimal), match_class, risk_status, reputation (0..1|None), rating, rating_count,
    sold, label_tier (0..1|None), label_text, warranty_return (bool), verified (bool), price_in_source (bool), availability,
    merchant, url, evidence_ids, differing, shipping_unknown, warning_signs (bool: a 'caution' status comes from real negative signs,
    not only from missing proof; default True).
    Returns {"cheaper": [...], "premium": [...], "excluded": [...], "notes": [...]}."""
    out = {"cheaper": [], "premium": [], "excluded": [], "notes": []}
    base = original.get("total_cost")
    if base is None or base <= 0:
        out["notes"].append("Harga penawaran awal belum diketahui, jadi alternatif tidak dapat dibandingkan.")
        return out
    classes = {"identical"} | ({"equivalent"} if allow_equivalent else set())
    comparable = [c["total_cost"] for c in candidates if c.get("match_class") == "identical" and c.get("total_cost")]
    med = Decimal(str(median(comparable))) if len(comparable) >= 3 else None
    for c in candidates:
        why = None
        if c.get("match_class") not in classes:
            why = "produknya tidak sama persis"
        elif c.get("risk_status") == "high_risk":
            why = "penjualnya berisiko tinggi"
        elif c.get("risk_status") == "caution" and c.get("warning_signs", True) and original.get("risk_status") != "caution":
            why = "penjualnya berstatus Waspada"      # a seller with warning signs is never offered as 'comparable' or 'stronger'
        elif c.get("availability") == "known_unavailable":
            why = "stok diketahui habis"
        elif not c.get("price_in_source") or c.get("total_cost") is None:
            why = "harganya tidak tertulis jelas di sumber"
        elif med is not None and c["total_cost"] < med * MARKET_FLOOR:
            why = "harga jauh di bawah pasar, perlu diwaspadai"
        if why:
            out["excluded"].append({"merchant": c.get("merchant"), "url": c.get("url"), "reason": why})
            continue
        diff = c["total_cost"] - base
        row = {"merchant": c.get("merchant"), "url": c.get("url"), "total_cost": c["total_cost"], "diff_rp": diff, "diff_pct": _pct(diff, base),
               "match_class": c["match_class"], "evidence_ids": list(c.get("evidence_ids") or []), "notes": [], "platform": c.get("platform"),
               "label_text": c.get("label_text"), "verified": bool(c.get("verified"))}
        adv = _advantages(c, original)
        row["advantages"] = [t for _, t in adv]
        row["drawbacks"] = _drawbacks(c, original, diff)
        if diff < 0 and RISK_RANK.get(c.get("risk_status"), 1) >= RISK_RANK.get(original.get("risk_status"), 1):
            rc, ro = c.get("reputation"), original.get("reputation")
            if rc is not None and ro is not None and rc < ro - REPUTATION_SLACK:
                out["excluded"].append({"merchant": c.get("merchant"), "url": c.get("url"), "reason": "lebih murah, tetapi reputasi tokonya jelas lebih lemah"})
                continue
            if rc is None or ro is None:
                row["notes"].append("reputasi belum dapat dibandingkan")
            row["advantages"] = [f"Lebih hemat Rp {_n(-diff)}"] + row["advantages"]
            row["reason"] = "Produk sama dengan harga total lebih rendah, dan penilaian penjualnya tidak lebih buruk."
            out["cheaper"].append(row)
        elif diff < 0:
            out["excluded"].append({"merchant": c.get("merchant"), "url": c.get("url"), "reason": "lebih murah, tetapi penilaian penjualnya lebih lemah"})
        elif diff > 0 and row["diff_pct"] is not None and row["diff_pct"] <= max_premium_pct and len(adv) >= 2:
            row["reason"] = f"Lebih mahal {row['diff_pct']:g}%, tetapi unggul pada {len(adv)} indikator kualitas yang terverifikasi."
            row["you_get"] = row["advantages"][:]
            out["premium"].append(row)
    out["cheaper"].sort(key=lambda r: r["diff_rp"])
    out["premium"].sort(key=lambda r: (-len(r["advantages"]), r["diff_rp"]))
    out["cheaper"], out["premium"] = out["cheaper"][:MAX_PER_GROUP], out["premium"][:MAX_PER_GROUP]
    if not candidates:
        out["notes"].append("Belum ditemukan penawaran lain untuk produk yang sama.")
    else:
        if not out["cheaper"]:
            out["notes"].append("Belum ditemukan toko lain yang lebih murah dengan kualitas penjual sebanding.")
        if not out["premium"]:
            out["notes"].append("Belum ditemukan toko lain yang sedikit lebih mahal tetapi jelas lebih meyakinkan.")
    return out
