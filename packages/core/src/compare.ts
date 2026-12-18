/** Cheaper / stronger-quality alternatives. Pure functions; every decision is made here, never by the model.
 *
 *  A candidate only enters a group when it passes all gates: same product (identical; 'equivalent' only when allowed,
 *  and then marked as such), not high risk, not known unavailable, price written in the source as rupiah, and not
 *  suspiciously far below the market.
 *  cheaper : costs less than the original, risk status the same or better, reputation not clearly worse.
 *  premium : costs more (at most maxPremiumPct more) and beats the original on >= 2 VERIFIED quality signals.
 *  Unverified signals (screenshot / typed by the user) never count as an advantage.
 *  Keys are snake_case on purpose: these objects go into the stored report JSON as they are. */
import { D, Decimal, medianDec } from "./decimal.js";
import { bayesRating } from "./reviews.js";

const RISK_RANK: Record<string, number> = { high_risk: 0, insufficient_information: 1, caution: 1, lower_risk: 2 };
const rank = (s: unknown) => RISK_RANK[String(s)] ?? 1;
export const MARKET_FLOOR = new Decimal("0.7"); // below 70% of the median of comparable prices = too good to be true
export const REPUTATION_SLACK = 0.1; // 'cheaper' may not be clearly worse on reputation
export const MAX_PER_GROUP = 3;

export interface CompareOffer {
  total_cost?: Decimal | null;
  match_class?: string;
  risk_status?: string;
  reputation?: number | null;
  rating?: number | null;
  rating_count?: number | null;
  sold?: number | null;
  label_tier?: number | null;
  label_text?: string | null;
  warranty_return?: boolean;
  verified?: boolean;
  price_in_source?: boolean;
  availability?: string;
  merchant?: string | null;
  url?: string | null;
  evidence_ids?: string[];
  differing?: string[];
  shipping_unknown?: boolean;
  platform?: string | null;
  /** a 'caution' status comes from real negative signs, not only from missing proof (default true) */
  warning_signs?: boolean | null;
}

export interface CompareRow {
  merchant: string | null;
  url: string | null;
  total_cost: Decimal;
  diff_rp: Decimal;
  diff_pct: number | null;
  match_class: string;
  evidence_ids: string[];
  notes: string[];
  platform: string | null;
  label_text: string | null;
  verified: boolean;
  advantages: string[];
  drawbacks: string[];
  reason?: string;
  you_get?: string[];
}
export interface Excluded {
  merchant: string | null;
  url: string | null;
  reason: string;
}
export interface CompareResult {
  cheaper: CompareRow[];
  premium: CompareRow[];
  excluded: Excluded[];
  notes: string[];
}

/** 1200 -> '1.200' (Indonesian thousands separator). */
export const idNumber = (x: Decimal | number): string => D(x).trunc().toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

const pct = (diff: Decimal, base: Decimal): number | null =>
  base.isZero() ? null : diff.div(base).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_EVEN).toNumber();

const warningSigns = (c: CompareOffer) => (c.warning_signs === undefined ? true : !!c.warning_signs);

/** Verified quality signals where candidate c is clearly better than original o. */
function advantages(c: CompareOffer, o: CompareOffer): [string, string][] {
  const adv: [string, string][] = [];
  if (!c.verified) return adv;
  if (rank(c.risk_status) > rank(o.risk_status)) adv.push(["risk", "Status penilaian penjual lebih baik"]);
  const ltC = c.label_tier ?? null, ltO = o.verified ? (o.label_tier ?? null) : null;
  if (ltC !== null && ltC > (ltO || 0)) adv.push(["label", `Label toko lebih tinggi (${c.label_text || "label resmi"})`]);
  const brC = c.rating != null ? bayesRating(c.rating, c.rating_count) : null;
  const brO = o.verified && o.rating != null ? bayesRating(o.rating, o.rating_count) : null;
  const nC = c.rating_count || 0, nO = o.verified ? o.rating_count || 0 : 0;
  if (brC !== null && (brO === null || brC >= brO + 0.2) && nC >= Math.max(2 * nO, 100)) {
    adv.push(["rating", `Rating lebih kuat (${String(c.rating).replace(".", ",")} dari ${idNumber(nC)} penilaian)`]);
  }
  const sC = c.sold || 0, sO = o.verified ? o.sold || 0 : 0;
  if (sC && sC >= Math.max(2 * sO, 50)) adv.push(["sold", `Lebih banyak terjual (${idNumber(sC)}+)`]);
  if (c.warranty_return && !(o.warranty_return && o.verified)) adv.push(["warranty", "Garansi/retur resmi tertulis jelas"]);
  return adv;
}

function drawbacks(c: CompareOffer, diff: Decimal): string[] {
  const d: string[] = [];
  if (diff.gt(0)) d.push("Harga lebih mahal");
  if (c.match_class === "equivalent") d.push("Setara, bukan identik" + (c.differing?.length ? ` (beda: ${c.differing.join(", ")})` : ""));
  if (c.shipping_unknown) d.push("Ongkos kirim belum diketahui");
  if (c.risk_status === "insufficient_information" || c.risk_status === "caution") {
    d.push(c.risk_status === "caution" && warningSigns(c) ? "Ada hal yang perlu diwaspadai pada penjual ini" : "Penjual belum dapat dinilai sepenuhnya dari sumber publik");
  }
  return d;
}

export function compareOffers(original: CompareOffer, candidates: CompareOffer[], o: { maxPremiumPct?: number; allowEquivalent?: boolean } = {}): CompareResult {
  const maxPremiumPct = o.maxPremiumPct ?? 30;
  const out: CompareResult = { cheaper: [], premium: [], excluded: [], notes: [] };
  const base = original.total_cost ?? null;
  if (base === null || base.lte(0)) {
    out.notes.push("Harga penawaran awal belum diketahui, jadi alternatif tidak dapat dibandingkan.");
    return out;
  }
  const classes = new Set(["identical", ...(o.allowEquivalent ? ["equivalent"] : [])]);
  const comparable = candidates.filter((c) => c.match_class === "identical" && c.total_cost && !c.total_cost.isZero()).map((c) => c.total_cost!);
  const med = comparable.length >= 3 ? medianDec(comparable) : null;
  const exclude = (c: CompareOffer, reason: string) => out.excluded.push({ merchant: c.merchant ?? null, url: c.url ?? null, reason });

  for (const c of candidates) {
    let why: string | null = null;
    if (!classes.has(String(c.match_class))) why = "produknya tidak sama persis";
    else if (c.risk_status === "high_risk") why = "penjualnya berisiko tinggi";
    else if (c.risk_status === "caution" && warningSigns(c) && original.risk_status !== "caution") why = "penjualnya berstatus Waspada"; // a seller with warning signs is never 'comparable' or 'stronger'
    else if (c.availability === "known_unavailable") why = "stok diketahui habis";
    else if (!c.price_in_source || c.total_cost == null) why = "harganya tidak tertulis jelas di sumber";
    else if (med !== null && c.total_cost.lt(med.times(MARKET_FLOOR))) why = "harga jauh di bawah pasar, perlu diwaspadai";
    if (why) {
      exclude(c, why);
      continue;
    }
    const total = c.total_cost!;
    const diff = total.minus(base);
    const adv = advantages(c, original);
    const row: CompareRow = { merchant: c.merchant ?? null, url: c.url ?? null, total_cost: total, diff_rp: diff, diff_pct: pct(diff, base),
      match_class: String(c.match_class), evidence_ids: [...(c.evidence_ids ?? [])], notes: [], platform: c.platform ?? null,
      label_text: c.label_text ?? null, verified: !!c.verified, advantages: adv.map(([, t]) => t), drawbacks: drawbacks(c, diff) };
    if (diff.lt(0) && rank(c.risk_status) >= rank(original.risk_status)) {
      const rc = c.reputation ?? null, ro = original.reputation ?? null;
      if (rc !== null && ro !== null && rc < ro - REPUTATION_SLACK) {
        exclude(c, "lebih murah, tetapi reputasi tokonya jelas lebih lemah");
        continue;
      }
      if (rc === null || ro === null) row.notes.push("reputasi belum dapat dibandingkan");
      row.advantages = [`Lebih hemat Rp ${idNumber(diff.neg())}`, ...row.advantages];
      row.reason = "Produk sama dengan harga total lebih rendah, dan penilaian penjualnya tidak lebih buruk.";
      out.cheaper.push(row);
    } else if (diff.lt(0)) {
      exclude(c, "lebih murah, tetapi penilaian penjualnya lebih lemah");
    } else if (diff.gt(0) && row.diff_pct !== null && row.diff_pct <= maxPremiumPct && adv.length >= 2) {
      row.reason = `Lebih mahal ${row.diff_pct}%, tetapi unggul pada ${adv.length} indikator kualitas yang terverifikasi.`;
      row.you_get = [...row.advantages];
      out.premium.push(row);
    }
  }
  out.cheaper.sort((a, b) => a.diff_rp.comparedTo(b.diff_rp));
  out.premium.sort((a, b) => b.advantages.length - a.advantages.length || a.diff_rp.comparedTo(b.diff_rp));
  out.cheaper = out.cheaper.slice(0, MAX_PER_GROUP);
  out.premium = out.premium.slice(0, MAX_PER_GROUP);
  if (!candidates.length) out.notes.push("Belum ditemukan penawaran lain untuk produk yang sama.");
  else {
    if (!out.cheaper.length) out.notes.push("Belum ditemukan toko lain yang lebih murah dengan kualitas penjual sebanding.");
    if (!out.premium.length) out.notes.push("Belum ditemukan toko lain yang sedikit lebih mahal tetapi jelas lebih meyakinkan.");
  }
  return out;
}
