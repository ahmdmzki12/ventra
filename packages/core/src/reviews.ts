/** Marketplace reputation signals: rating corrected for review volume, store-label tiers and review-pattern checks.
 *  Thresholds are defaults to be calibrated on the team's evaluation set; they are not validated.
 *  A rating or a label alone never proves a seller is safe; these signals are only ever 'low' severity. */
import { tx } from "./i18n.js";
import type { Num } from "./decimal.js";

export const PRIOR_RATING = 4.0; // what we assume about a rating backed by almost no reviews
export const PRIOR_WEIGHT = 25; // how many reviews it takes before the shown rating dominates

// store labels as platforms show them -> tier 0..1 (higher = stricter platform vetting); matched case-insensitively
const LABEL_TIERS: [RegExp, number, string][] = [
  [/\b(mall|lazmall|official\s*store|toko\s*resmi|brand\s*resmi|official)\b/, 1.0, "official"],
  [/(star\s*\+|star\s*plus|power\s*merchant\s*pro|preferred\s*\+)/, 0.8, "high"],
  [/\b(star|power\s*merchant|preferred|super\s*seller)\b/, 0.6, "mid"],
];

const num = (x: Num | null | undefined): number | null => (x === null || x === undefined ? null : Number(x));

/** [score, tier] for a label text, or [null, null] when no label is known. Unknown label text -> [0.3, 'other']. */
export function storeLabelTier(label: unknown): [number, string] | [null, null] {
  const t = String(label ?? "").trim().toLowerCase();
  if (!t) return [null, null];
  for (const [pat, score, name] of LABEL_TIERS) if (pat.test(t)) return [score, name];
  return [0.3, "other"];
}

/** Rating pulled towards PRIOR_RATING when it rests on few reviews. Count unknown -> treated as very few (1). */
export function bayesRating(rating: Num | null | undefined, count: Num | null | undefined): number | null {
  const r = num(rating);
  if (r === null) return null;
  const n = Math.max(Math.trunc(num(count) ?? 0), 0) || 1;
  return (n * r + PRIOR_WEIGHT * PRIOR_RATING) / (n + PRIOR_WEIGHT);
}

/** 0..1 marketplace reputation, or null when nothing is known (unknown is never treated as good).
 *  Weights: corrected rating 0.6, sales volume 0.25, store label 0.15 - renormalised over the parts that are known. */
export function reputationScore(o: { rating?: Num | null; ratingCount?: Num | null; sold?: number | null; label?: string | null } = {}): number | null {
  const parts: [number, number][] = [];
  const br = bayesRating(o.rating, o.ratingCount);
  if (br !== null) parts.push([0.6, Math.min(1, Math.max(0, (br - 3.0) / 2.0))]); // 3.0 -> 0, 5.0 -> 1
  if (o.sold !== null && o.sold !== undefined && o.sold >= 0) parts.push([0.25, Math.min(1, Math.log10(o.sold + 1) / 4.0)]); // 10.000 sold -> 1
  const [ls] = storeLabelTier(o.label);
  if (ls !== null) parts.push([0.15, ls]);
  if (!parts.length) return null;
  return parts.reduce((t, [w, s]) => t + w * s, 0) / parts.reduce((t, [w]) => t + w, 0);
}

const normText = (t: unknown): string => String(t ?? "").toLowerCase().replace(/\s+/g, " ").replace(/[^a-z0-9 ]/g, "").trim();

const AGE_UNITS: [string, number][] = [["(tahun|thn|th|years?|yrs?)", 12], ["(bulan|bln|months?|mos?)", 1], ["(minggu|mgg|weeks?|hari|days?)", 0]];

/** 'Bergabung 2 tahun lalu' -> 24, '5 bulan' -> 5, 'Joined 3 weeks ago' -> 0, 'sejak 2019' -> years since 2019 * 12.
 *  null when the text says nothing usable. A lower bound: '2 tahun' may mean 2 years and some months. */
export function storeAgeMonths(text: unknown, nowYear?: number): number | null {
  const t = String(text ?? "").toLowerCase();
  if (!t.trim()) return null;
  const y = t.match(/\b(199\d|20\d\d)\b/);
  if (y && /(sejak|since|bergabung|joined|tahun\s+\d{4})/.test(t)) {
    return Math.max(0, ((nowYear ?? new Date().getFullYear()) - Number(y[1])) * 12);
  }
  for (const [pat, mult] of AGE_UNITS) {
    const m = t.match(new RegExp("(\\d+)\\s*\\+?\\s*" + pat));
    if (m) return Number(m[1]) * mult;
  }
  return null;
}

export interface ReviewFinding {
  code: string;
  polarity: "negative" | "positive";
  severity: "low";
  detail: string;
}
export interface ReviewSample {
  text?: string | null;
  stars?: string | number | null;
}

const g = (x: number): string => String(Number(x.toPrecision(6))); // Python's '{:g}'

/** Findings from data actually visible in the source. storeAge: months since the store joined (storeAgeMonths). */
export function analyzeReviews(o: {
  rating?: Num | null; reviewCount?: Num | null; sold?: number | null; reviews?: readonly ReviewSample[]; label?: string | null;
  storeRating?: Num | null; storeRatingCount?: Num | null; storeAge?: number | null; storeSold?: number | null;
} = {}): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const add = (code: string, polarity: ReviewFinding["polarity"], detail: string) => out.push({ code, polarity, severity: "low", detail });
  const r = num(o.rating), nRaw = num(o.reviewCount), n = nRaw === null ? null : Math.trunc(nRaw);

  if (r !== null && n !== null) {
    if (r >= 4.8 && n < 10) add("few_reviews_high_rating", "negative", tx(`Rating ${g(r)} hanya berasal dari ${n} ulasan, sehingga belum kuat sebagai bukti.`, `The ${g(r)} rating comes from only ${n} reviews, so it is not strong evidence yet.`));
    if (r < 4.0 && n >= 20) add("low_rating", "negative", tx(`Rating ${g(r)} dari ${n} ulasan tergolong rendah untuk marketplace.`, `A ${g(r)} rating from ${n} reviews is low for a marketplace.`));
    if (r >= 4.5 && n >= 100) add("strong_review_volume", "positive", tx(`Rating ${g(r)} didukung oleh ${n} ulasan.`, `The ${g(r)} rating is backed by ${n} reviews.`));
  }
  if (n !== null && o.sold && o.sold > 0 && n > o.sold * 1.2 + 5) {
    add(
      "reviews_exceed_sales",
      "negative",
      tx(`Jumlah ulasan (${n}) lebih banyak daripada jumlah terjual yang tampil (${o.sold}); angka ini tidak konsisten.`, `There are more reviews (${n}) than the units shown as sold (${o.sold}); these numbers are inconsistent.`),
    );
  }
  const sample = (o.reviews ?? []).filter((x) => normText(x.text));
  if (sample.length >= 5) {
    const texts = sample.map((x) => normText(x.text));
    const counts = new Map<string, number>();
    for (const t of texts) counts.set(t, (counts.get(t) ?? 0) + 1);
    const top = Math.max(...counts.values());
    if (top / texts.length >= 0.4) add("duplicate_reviews", "negative", tx(`${top} dari ${texts.length} ulasan yang terbaca isinya sama persis.`, `${top} of the ${texts.length} reviews read are word-for-word identical.`));
    const short = texts.filter((t) => t.split(/\s+/).filter(Boolean).length <= 3);
    const fives = sample.filter((x) => String(x.stars ?? "").startsWith("5"));
    if (short.length / sample.length >= 0.7 && fives.length === sample.length) {
      add("generic_short_reviews", "negative", tx("Sebagian besar ulasan yang terbaca sangat singkat dan seragam bintang 5.", "Most reviews read are very short and uniformly 5 stars."));
    }
  }
  const sr = num(o.storeRating), snRaw = num(o.storeRatingCount), sn = snRaw === null ? null : Math.trunc(snRaw);
  if (sr !== null && sr < 4.5 && (sn ?? 0) >= 30) {
    add(
      "store_rating_low",
      "negative",
      tx(`Rating toko ${g(sr)} dari ${sn} penilaian lebih rendah dari umumnya toko marketplace (biasanya 4,7 ke atas).`, `A store rating of ${g(sr)} from ${sn} reviews is lower than most marketplace stores (usually 4.7 or higher).`),
    );
  }
  if (sr !== null && sr >= 4.8 && sn !== null && sn >= 500) add("strong_store_rating", "positive", tx(`Rating toko ${g(sr)} dari ${sn} penilaian.`, `Store rating ${g(sr)} from ${sn} reviews.`));
  const volume = Math.max(o.sold ?? 0, o.storeSold ?? 0);
  if (o.storeAge !== null && o.storeAge !== undefined) {
    if (o.storeAge < 3 && volume >= 1000) {
      add(
        "new_store_high_volume",
        "negative",
        tx(`Toko baru bergabung sekitar ${o.storeAge} bulan tetapi menampilkan ${volume} terjual; angka ini perlu diwaspadai.`, `The store joined only about ${o.storeAge} months ago but shows ${volume} sold; treat this number with care.`),
      );
    } else if (o.storeAge < 3) add("new_store", "negative", tx("Toko baru bergabung kurang dari 3 bulan; riwayatnya belum banyak.", "The store joined less than 3 months ago; it has little history yet."));
    else if (o.storeAge >= 24) add("long_store_history", "positive", tx(`Toko sudah aktif di platform sekitar ${Math.floor(o.storeAge / 12)} tahun.`, `The store has been active on the platform for about ${Math.floor(o.storeAge / 12)} years.`));
  }
  if (storeLabelTier(o.label)[1] === "official") {
    add("official_store_label", "positive", tx(`Toko berlabel "${o.label}" di platform (status resmi/terkurasi platform).`, `The store is labelled "${o.label}" on the platform (official/curated status).`));
  }
  return out;
}
