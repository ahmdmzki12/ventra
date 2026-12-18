"""Deterministic product matching. Images or similar names never establish identity."""
import re
from dataclasses import dataclass, field

IDENTICAL, EQUIVALENT, POSSIBLE, REJECTED = "identical", "equivalent", "possible", "rejected"

REQUIRED_ATTRS = {  # extend per category; start small for the demo
    "phone": ("brand", "model", "storage", "condition"),
    "laptop": ("brand", "model", "ram", "storage", "condition"),
    "generic": ("brand", "model", "condition"),
}
EQUIVALENT_ALLOWED_DIFFS = {  # attributes that may differ for an *equivalent* product
    "phone": {"brand", "model", "storage"},
    "laptop": {"brand", "model", "ram", "storage"},
    "generic": {"brand", "model"},
}


@dataclass
class MatchResult:
    match_class: str
    matched: list = field(default_factory=list)
    differing: list = field(default_factory=list)
    unknown: list = field(default_factory=list)


def _norm(v):
    return None if v in (None, "", "unknown") else str(v).strip().lower()


_TYPE_STOP = {"dan", "untuk", "the", "and", "for", "with", "dengan", "baru", "new", "original", "ori", "murah", "pria", "wanita", "anak"}


def _type_words(v):
    """Kind of item ('sandal', 'sandal gunung', 'HP', 'laptop') as a set of words; synonyms are the extractor's job."""
    return {w for w in re.findall(r"[a-z0-9]+", str(v or "").lower()) if len(w) >= 2 and w not in _TYPE_STOP}


def match_product(reference: dict, candidate: dict, category: str = "generic") -> MatchResult:
    """Identical: every required attribute known and equal. Equivalent: same kind of item, at least one attribute in common,
    and only attributes that may differ for this category differ. A different kind of item (a sandal vs a motorbike) is rejected."""
    required = REQUIRED_ATTRS.get(category, REQUIRED_ATTRS["generic"])
    allowed = EQUIVALENT_ALLOWED_DIFFS.get(category, EQUIVALENT_ALLOWED_DIFFS["generic"])
    res = MatchResult(POSSIBLE)
    rt, ct = _type_words(reference.get("type")), _type_words(candidate.get("type"))
    if rt and ct and not (rt & ct):
        res.match_class, res.differing = REJECTED, ["type"]
        return res
    for a in required:
        r, c = _norm(reference.get(a)), _norm(candidate.get(a))
        if r is None or c is None:
            res.unknown.append(a)
        elif r == c:
            res.matched.append(a)
        else:
            res.differing.append(a)
    if res.differing:
        same_kind = bool(rt and ct)
        res.match_class = EQUIVALENT if (set(res.differing) <= allowed and (res.matched or same_kind)) else REJECTED
    elif res.unknown:
        res.match_class = POSSIBLE
    else:
        res.match_class = IDENTICAL
    return res
