"""Marketplace reputation signals: rating corrected for review volume, store-label tiers and review-pattern checks.
Pure functions. Thresholds are defaults to be calibrated on the team's evaluation set; they are not validated.
A rating or a label alone never proves a seller is safe; these signals are only ever 'low' severity."""
import datetime
import math
import re
from collections import Counter
from decimal import Decimal

PRIOR_RATING = 4.0      # what we assume about a rating backed by almost no reviews
PRIOR_WEIGHT = 25       # how many reviews it takes before the shown rating dominates

# store labels as platforms show them -> tier 0..1 (higher = stricter platform vetting); matched case-insensitively
LABEL_TIERS = [
    (r"\b(mall|lazmall|official\s*store|toko\s*resmi|brand\s*resmi|official)\b", 1.0, "official"),
    (r"(star\s*\+|star\s*plus|power\s*merchant\s*pro|preferred\s*\+)", 0.8, "high"),
    (r"\b(star|power\s*merchant|preferred|super\s*seller)\b", 0.6, "mid"),
]


def store_label_tier(label):
    """(score, tier_name) for a label text, or (None, None) when no label is known. Unknown label text -> (0.3, 'other')."""
    t = str(label or "").strip().lower()
    if not t:
        return None, None
    for pat, score, name in LABEL_TIERS:
        if re.search(pat, t):
            return score, name
    return 0.3, "other"


def bayes_rating(rating, count):
    """Rating pulled towards PRIOR_RATING when it rests on few reviews. count unknown -> treated as very few (1)."""
    if rating is None:
        return None
    r, n = float(rating), max(int(count or 0), 0) or 1
    return (n * r + PRIOR_WEIGHT * PRIOR_RATING) / (n + PRIOR_WEIGHT)


def reputation_score(*, rating=None, rating_count=None, sold=None, label=None):
    """0..1 marketplace reputation, or None when nothing is known (unknown is never treated as good).
    Weights: corrected rating 0.6, sales volume 0.25, store label 0.15 - renormalised over the parts that are known."""
    parts = []
    br = bayes_rating(rating, rating_count)
    if br is not None:
        parts.append((0.6, min(1.0, max(0.0, (br - 3.0) / 2.0))))      # 3.0 -> 0, 5.0 -> 1
    if sold is not None and sold >= 0:
        parts.append((0.25, min(1.0, math.log10(sold + 1) / 4.0)))       # 10.000 sold -> 1
    ls, _ = store_label_tier(label)
    if ls is not None:
        parts.append((0.15, ls))
    if not parts:
        return None
    return sum(w * s for w, s in parts) / sum(w for w, _ in parts)


def _norm_text(t):
    return re.sub(r"[^a-z0-9 ]", "", re.sub(r"\s+", " ", str(t or "").lower())).strip()


_AGE_UNITS = [(r"(tahun|thn|th|years?|yrs?)", 12), (r"(bulan|bln|months?|mos?)", 1), (r"(minggu|mgg|weeks?|hari|days?)", 0)]


def store_age_months(text, now_year=None):
    """'Bergabung 2 tahun lalu' -> 24, '5 bulan' -> 5, 'Joined 3 weeks ago' -> 0, 'sejak 2019' -> years since 2019 * 12.
    None when the text says nothing usable. A lower bound: '2 tahun' may mean 2 years and some months."""
    t = str(text or "").lower()
    if not t.strip():
        return None
    m = re.search(r"\b(19[9]\d|20\d\d)\b", t)
    if m and re.search(r"(sejak|since|bergabung|joined|tahun\s+\d{4})", t):
        y = now_year or datetime.date.today().year
        return max(0, (y - int(m.group(1))) * 12)
    for pat, mult in _AGE_UNITS:
        m = re.search(r"(\d+)\s*\+?\s*" + pat, t)
        if m:
            return int(m.group(1)) * mult
    return None


def analyze_reviews(*, rating=None, review_count=None, sold=None, reviews=(), label=None,
                    store_rating=None, store_rating_count=None, store_age=None, store_sold=None):
    """Returns findings [{code, polarity, severity, detail}]. reviews: [{"text", "stars"}] actually visible in the source.
    store_age: months since the store joined the platform (store_age_months)."""
    out = []
    r = float(rating) if rating is not None else None
    n = int(review_count) if review_count is not None else None

    def add(code, pol, detail):
        out.append({"code": code, "polarity": pol, "severity": "low", "detail": detail})

    if r is not None and n is not None:
        if r >= 4.8 and n < 10:
            add("few_reviews_high_rating", "negative", f"Rating {r:g} hanya berasal dari {n} ulasan, sehingga belum kuat sebagai bukti.")
        if r < 4.0 and n >= 20:
            add("low_rating", "negative", f"Rating {r:g} dari {n} ulasan tergolong rendah untuk marketplace.")
        if r >= 4.5 and n >= 100:
            add("strong_review_volume", "positive", f"Rating {r:g} didukung oleh {n} ulasan.")
    if n is not None and sold is not None and sold > 0 and n > sold * 1.2 + 5:
        add("reviews_exceed_sales", "negative", f"Jumlah ulasan ({n}) lebih banyak daripada jumlah terjual yang tampil ({sold}); angka ini tidak konsisten.")
    sample = [x for x in (reviews or []) if _norm_text(x.get("text"))]
    if len(sample) >= 5:
        texts = [_norm_text(x["text"]) for x in sample]
        top = Counter(texts).most_common(1)[0][1]
        if top / len(texts) >= 0.4:
            add("duplicate_reviews", "negative", f"{top} dari {len(texts)} ulasan yang terbaca isinya sama persis.")
        short = [x for x, t in zip(sample, texts) if len(t.split()) <= 3]
        fives = [x for x in sample if str(x.get("stars") or "").startswith("5")]
        if len(short) / len(sample) >= 0.7 and len(fives) == len(sample):
            add("generic_short_reviews", "negative", "Sebagian besar ulasan yang terbaca sangat singkat dan seragam bintang 5.")
    sr = float(store_rating) if store_rating is not None else None
    sn = int(store_rating_count) if store_rating_count is not None else None
    if sr is not None and sr < 4.5 and (sn or 0) >= 30:
        add("store_rating_low", "negative", f"Rating toko {sr:g} dari {sn} penilaian lebih rendah dari umumnya toko marketplace (biasanya 4,7 ke atas).")
    if sr is not None and sr >= 4.8 and sn is not None and sn >= 500:
        add("strong_store_rating", "positive", f"Rating toko {sr:g} dari {sn} penilaian.")
    volume = max(sold or 0, store_sold or 0)
    if store_age is not None:
        if store_age < 3 and volume >= 1000:
            add("new_store_high_volume", "negative", f"Toko baru bergabung sekitar {store_age} bulan tetapi menampilkan {volume} terjual; angka ini perlu diwaspadai.")
        elif store_age < 3:
            add("new_store", "negative", "Toko baru bergabung kurang dari 3 bulan; riwayatnya belum banyak.")
        elif store_age >= 24:
            add("long_store_history", "positive", f"Toko sudah aktif di platform sekitar {store_age // 12} tahun.")
    _, tier = store_label_tier(label)
    if tier == "official":
        add("official_store_label", "positive", f"Toko berlabel \"{label}\" di platform (status resmi/terkurasi platform).")
    return out
