"""Report Validator. Deterministic checks; a report that fails is never shown as completed."""
import re
from decimal import Decimal, InvalidOperation

BANNED = [re.compile(p, re.I) for p in [
    r"100\s*%\s*(safe|aman|legit|terpercaya|asli)", r"\b(is|are|was)\s+guaranteed\b", r"\b(dijamin|terjamin)\s+(aman|asli|legit)",
    r"verified\s+seller", r"penjual\s+terverifikasi", r"scam-?free", r"bebas\s+penipuan", r"pasti\s+(penipu|aman)",
    r"\b(adalah|merupakan)\s+(seorang\s+)?(penipu|scammer)\b", r"\bis\s+a\s+scam(mer)?\b", r"terbukti\s+(menipu|penipu)",
    r"terjamin\s+kualitas", r"kualitas(nya)?\s+terjamin", r"pasti\s+asli", r"\bdijamin\b"]]
BS_DISCLAIMER = ("Hasil ini adalah estimasi berdasarkan sumber publik dan asumsi yang tercantum. Bukan nasihat keuangan atau hukum; "
                "verifikasi secara mandiri sebelum mengambil keputusan.")
KINDS = {"fact", "estimate", "assumption", "unknown", "user_provided"}
RISK = {"lower_risk", "caution", "high_risk", "insufficient_information"}
DISCLAIMER = ("VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan. VENTRA tidak dapat menjamin bahwa "
              "penjual atau transaksi tertentu aman. Gunakan metode pembayaran yang terlindungi.")


def has_banned(text: str) -> bool:
    return any(p.search(text or "") for p in BANNED)


def _texts(report):
    yield report.get("summary", "")
    for s in report.get("sections", []):
        for c in s.get("claims", []):
            yield c.get("text", "")
    simple = report.get("simple") or {}
    for k in ("headline", "meaning"):
        yield simple.get(k) or ""
    for k in ("good", "watch", "tips"):
        yield from (simple.get(k) or [])
    comp = report.get("comparison") or {}
    for grp in ("cheaper", "premium"):
        for r in comp.get(grp) or []:
            yield r.get("reason") or ""
            yield from (r.get("advantages") or [])
            yield from (r.get("drawbacks") or [])
    yield from comp.get("notes") or []


def _dec(x):
    try:
        return Decimal(str(x))
    except (InvalidOperation, ValueError):
        return None


def validate_report(report: dict, known_evidence_ids: set, expected_sections: int) -> dict:
    issues = []
    for t in _texts(report):
        if has_banned(t):
            issues.append(f"language not allowed: '{t[:60]}'")
    secs = report.get("sections", [])
    if len(secs) != expected_sections:
        issues.append(f"expected {expected_sections} sections, found {len(secs)}")
    for s in secs:
        for c in s.get("claims", []):
            k = c.get("kind")
            if k not in KINDS:
                issues.append(f"section {s.get('n')}: invalid claim kind")
                continue
            ev = c.get("evidence_ids", [])
            if k in ("fact", "estimate") and not ev:
                issues.append(f"section {s.get('n')}: {k} claim without evidence")
            for e in ev:
                if e not in known_evidence_ids:
                    issues.append(f"section {s.get('n')}: unknown evidence id {e}")
    if report.get("disclaimer") not in (DISCLAIMER, BS_DISCLAIMER):
        issues.append("standing disclaimer missing")
    if report.get("type") == "smart_purchase":
        risk = report.get("risk", {})
        if risk.get("status") not in RISK:
            issues.append("invalid risk status")
        for o in report.get("offers", []):
            if o.get("match_class") == "identical" and (o.get("differing") or o.get("unknown")):
                issues.append(f"offer {o.get('offer_id')} labeled identical but has differing/unknown attributes")
            p, sh = _dec(o.get("price")), o.get("shipping")
            tot = _dec(o.get("total_cost"))
            if p is not None and tot is not None:
                exp = p + (_dec(sh) or Decimal(0))
                if tot != exp:
                    issues.append(f"offer {o.get('offer_id')} total cost does not reconcile")
        if risk.get("status") == "lower_risk" and not risk.get("evidence_ids"):
            issues.append("lower_risk without cited evidence")
    return {"ok": not issues, "issues": issues[:20]}
