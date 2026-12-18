import {
  CAUTION,
  compareOffers,
  DEFAULT_WEIGHTS,
  HIGH_RISK,
  INSUFFICIENT,
  LOWER_RISK,
  storeLabelTier,
  type CompareOffer,
  type Decimal,
  type MatchResult,
  type RankResult,
  type RiskStatus,
} from "@ventra/core";
import { untrusted, type Ctx } from "../../pipeline/ctx.js";
import { DISCLAIMER, hasBanned } from "../../pipeline/validator.js";
import type { Candidate, OfferRep, Rejected } from "./alternatives.js";
import { ATTR_ID, COND_ID, LABEL, MATCH_ID, PAY_ID, STATUS_ID, byEvidenceNumber, fmt, reasonId, rp } from "./common.js";
import { field, productLabel, type Listing } from "./listing.js";
import { hasWarningSigns, listingReputation, type Investigation } from "./seller.js";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Cost {
  total: Decimal | null;
  is_minimum_estimate: boolean;
  unknown_components: string[];
}

/** What the report knows about each offer (the original and the alternatives), keyed by offer id. */
export interface OfferMeta {
  merchant: string;
  url: string | null;
  match: MatchResult | null;
  cost: Cost;
  price: Decimal | null;
  shipping: Decimal | null;
  inv: Investigation;
  evidence_id: string | null;
  claims?: string[];
  payment_text?: string | null;
  rep?: OfferRep;
}
export type Meta = Record<string, OfferMeta>;

/** Cheaper / stronger-quality groups (decided in core/compare). */
export function buildComparison(ctx: Ctx, L: Listing, cands: Candidate[], origInv: Investigation, origCost: Cost, meta: Meta): J {
  const vv = (d: { value: number | string; status: string } | null) => (d && d.status === "verified" ? d.value : null);
  const st = L.store;
  const ps = L.product_stats;
  const oVerified = !!L.url_evidence_id && [...Object.values(st), ...Object.values(ps)].some((d) => d && d.status === "verified");
  const [oRating, oCount] = vv(st.rating) !== null ? [vv(st.rating), vv(st.rating_count)] : [vv(ps.rating), vv(ps.review_count)];
  const original: CompareOffer = {
    total_cost: origCost.total,
    risk_status: origInv.status,
    reputation: listingReputation(L),
    rating: oRating as number | null,
    rating_count: oCount as number | null,
    sold: ((vv(ps.sold) || vv(st.sold)) ?? null) as number | null,
    label_tier: storeLabelTier(vv(st.label))[0],
    warranty_return: L.warranty_return_claims.length > 0 && oVerified,
    verified: oVerified,
  };
  const rows: (CompareOffer & { total_cost: Decimal | null })[] = cands.map((c) => {
    const mt = meta[c.offer_id]!;
    const r = c.rep;
    return {
      merchant: c.merchant,
      url: c.url,
      total_cost: mt.cost.total,
      match_class: c.match.matchClass,
      risk_status: mt.inv.status,
      reputation: r.score,
      rating: r.rating,
      rating_count: r.rating_count,
      sold: r.sold,
      label_tier: storeLabelTier(r.label)[0],
      label_text: r.label,
      warranty_return: r.warranty_verified,
      verified: r.signals.length > 0 || r.warranty_verified,
      price_in_source: true,
      availability: c.availability,
      evidence_ids: [c.evidence_id],
      differing: c.match.differing.map((a) => ATTR_ID[a] ?? a),
      shipping_unknown: mt.cost.is_minimum_estimate,
      platform: c.platform,
      warning_signs: hasWarningSigns(mt.inv),
    };
  });
  const pct = ctx.s.SMART_MAX_PREMIUM_PCT;
  const res = compareOffers(original, rows, { maxPremiumPct: pct, allowEquivalent: !!ctx.m.input.allow_equivalent });
  const j = (r: J) => ({ ...r, total_cost: fmt(r.total_cost), diff_rp: fmt(r.diff_rp.abs()), diff_sign: r.diff_rp.lt(0) ? "-" : "+" });
  let others: J[] = [];
  if (original.total_cost === null) {
    const sorted = [...rows].sort((a, b) => (a.total_cost === null ? 1 : b.total_cost === null ? -1 : a.total_cost.comparedTo(b.total_cost)));
    for (const r of sorted) {
      if ((r.match_class === "identical" || r.match_class === "equivalent") && r.risk_status !== "high_risk" && r.total_cost !== null) {
        others.push({
          merchant: r.merchant,
          url: r.url,
          total_cost: fmt(r.total_cost),
          platform: r.platform,
          match_class: r.match_class,
          rating: r.rating,
          rating_count: r.rating_count,
          sold: r.sold,
          label_text: r.label_text,
          risk_status: r.risk_status,
          evidence_ids: r.evidence_ids,
        });
      }
    }
    others = others.slice(0, 4);
  }
  return { cheaper: res.cheaper.map(j), premium: res.premium.map(j), excluded: res.excluded, notes: res.notes, max_premium_pct: pct, others };
}

const COMP_ID: Record<string, string> = {
  match: "kecocokan produk",
  credibility: "bukti tentang penjual",
  safety: "keamanan pembayaran",
  price: "harga",
  after_sales: "garansi/retur",
  reputation: "reputasi toko di marketplace",
};

/** 'kecocokan produk 100% (bobot 25%), ...' - a score is never shown without what it is made of. */
export function scoreParts(comp: Record<string, number | null>): string {
  return Object.entries(comp)
    .filter(([k]) => k in COMP_ID)
    .map(([k, v]) => `${COMP_ID[k]} ${v === null ? "belum diketahui" : `${Math.round(v * 100)}%`} (bobot ${Math.round(DEFAULT_WEIGHTS[k as keyof typeof DEFAULT_WEIGHTS] * 100)}%)`)
    .join(", ");
}

const HEADLINE: Record<RiskStatus, [string, string]> = {
  [LOWER_RISK]: [
    "Tidak ditemukan tanda bahaya serius",
    "Dari sumber yang kami periksa, penjual ini punya jejak yang konsisten dan pembayarannya terlindungi. " +
      "Tetap ikuti langkah aman di bawah, karena tidak ada pemeriksaan yang sempurna.",
  ],
  [CAUTION]: ["Boleh dipertimbangkan, tapi hati-hati", "Kami menemukan beberapa hal yang belum jelas atau perlu diwaspadai. Baca poin-poin di bawah sebelum membayar."],
  [HIGH_RISK]: ["Sebaiknya jangan bayar dulu", "Kami menemukan tanda bahaya serius dari beberapa sumber. Pertimbangkan membeli dari toko lain yang lebih jelas."],
  [INSUFFICIENT]: [
    "Belum cukup data untuk menilai penjual ini",
    "Kami belum menemukan cukup informasi tentang penjual ini di internet. Ini bukan berarti penjualnya buruk, " +
      "tetapi Anda perlu lebih berhati-hati dan memakai cara bayar yang terlindungi.",
  ],
};
const FACT_ROWS: [string, string | null][] = [
  ["Nama toko", null],
  ["Rating toko", "s.rating"],
  ["Jumlah penilaian toko", "s.rating_count"],
  ["Label toko", "s.label"],
  ["Toko terjual", "s.sold"],
  ["Bergabung", "s.joined"],
  ["Lokasi", "s.location"],
  ["Rating produk", "p.rating"],
  ["Jumlah ulasan produk", "p.review_count"],
  ["Produk terjual", "p.sold"],
];
const SELLER_SOURCE: Record<string, string> = {
  page: "Terbaca dari halaman toko",
  link: "Dari tautan (belum dicek)",
  screenshot: "Dari screenshot (belum dicek)",
  search: "Dari hasil pencarian (belum dicek)",
  manual: "Diisi Anda (belum dicek)",
  listing: "Dari iklan (belum dicek)",
};
const SIMPLE_STATUS: Record<string, string> = {
  verified: "Terbaca dari halaman toko",
  unverified: "Dari screenshot (belum dicek)",
  user_provided: "Diisi Anda (belum dicek)",
};

export function statusText(L: Listing, status: string, table: Record<string, string>): string {
  if (status === "unverified" && L.data_source === "search") {
    return table === SIMPLE_STATUS ? "Dari hasil pencarian (belum dicek)" : "dari hasil mesin pencari, belum dapat diverifikasi";
  }
  return table[status] ?? status;
}

export function safetyTips(L: Listing, status: RiskStatus): string[] {
  let src: { kind: string | null } = L.source_link;
  let plat = L.source_link.kind === "marketplace" ? L.source_link.platform : null;
  if (!src.kind && L.platform_seen) {
    src = { kind: "marketplace" }; // a screenshot of a marketplace page: marketplace advice applies
    plat = L.platform_seen;
  }
  const tips: string[] = [];
  if (status === HIGH_RISK) tips.push("Tunda pembayaran. Jika sudah terlanjur transfer, segera hubungi bank Anda dan simpan semua bukti.");
  if (["bank_transfer", "ewallet", "other"].includes(L.payment_requested)) {
    tips.push("Penjual meminta pembayaran langsung (di luar aplikasi). Pembayaran seperti ini tidak dilindungi jika barang tidak dikirim.");
  }
  if (src.kind === "marketplace") {
    tips.push(
      `Bayar hanya lewat tombol beli/checkout resmi ${plat}, jangan transfer langsung ke rekening penjual.`,
      "Jangan mau diajak pindah ke WhatsApp atau chat lain untuk bertransaksi.",
      "Cek lagi varian (ukuran, warna, kapasitas) sebelum checkout.",
      "Baca kebijakan retur dan garansi di halaman produk.",
      "Rekam video saat membuka paket, sebagai bukti jika ada masalah.",
    );
    if (!Object.values(L.store).some(Boolean)) {
      tips.push(
        `Data toko tidak terbaca otomatis. Sebelum membayar, buka halaman toko di aplikasi ${plat} dan cek sendiri: ` +
          "rating toko, jumlah penilaian, jumlah terjual, dan sudah berapa lama toko bergabung.",
      );
    }
  } else {
    tips.push(
      "Minta foto atau video produk terbaru dengan tulisan nama Anda dan tanggal hari ini.",
      "Cek nomor rekening atau nomor HP penjual di cekrekening.id sebelum transfer.",
      "Utamakan COD, rekening bersama (rekber) tepercaya, atau checkout di marketplace.",
      'Jangan transfer DP hanya karena didesak "stok terakhir" atau "promo hari ini".',
      "Simpan semua bukti percakapan dan pembayaran.",
    );
  }
  return tips;
}

/** Plain-language summary for non-experts, built from structured data in code. */
export function buildSimple(L: Listing, origInv: Investigation, rejected: Rejected, ev0: string[]): J {
  const status = origInv.status;
  const [head, meaning] = HEADLINE[status];
  const facts = FACT_ROWS.map(([label, key]) => {
    if (key === null) {
      const ss = L.seller_source;
      return {
        label,
        value: L.seller || "Tidak ditemukan",
        status: L.seller ? (ss === "page" && L.url_evidence_id ? "verified" : "user_provided") : "not_found",
        status_text: L.seller ? SELLER_SOURCE[ss ?? ""] ?? "Dari iklan" : "Tidak ditemukan",
      };
    }
    const d = field(L, key);
    return {
      label,
      value: d ? d.text : "Tidak ditemukan",
      status: d ? d.status : "not_found",
      status_text: d ? statusText(L, d.status, SIMPLE_STATUS) : "Tidak ditemukan",
    };
  });
  const good = origInv.indicators.filter((i) => i.polarity === "positive").map((i) => i.explanation);
  if (origInv.payment_protection_documented === true) good.push("Pembayaran lewat platform (dana ditahan platform sampai barang diterima).");
  const watch = origInv.indicators.filter((i) => i.polarity === "negative").map((i) => i.explanation);
  if (status === INSUFFICIENT) watch.push("Informasi tentang penjual ini di internet masih sedikit, jadi belum bisa dinilai dengan yakin.");
  if (!origInv.payment_protection_documented && status !== HIGH_RISK) watch.push("Belum terlihat bahwa pembayaran ini dilindungi oleh platform.");
  if (L.source_link.kind === "social") watch.push("Iklan dari media sosial tidak punya rating toko atau jumlah terjual yang bisa dicek.");
  if (L.price_unknown) watch.unshift("Harga listing ini tidak terbaca otomatis. Cek harga final di aplikasi, lalu bandingkan dengan harga pasar di bawah.");
  watch.push(...L.reputation_notes.filter((n) => n.includes("tidak dihitung")));
  const ignored = Object.values(rejected).reduce((a, b) => a + b, 0);
  const src = L.source_link;
  const fromSearch = L.data_source === "search";
  const source = src.platform
    ? `Tautan ${src.platform}${fromSearch ? " (dibaca dari hasil pencarian)" : ""}`
    : ev0.length
      ? `Screenshot${L.platform_seen ? ` halaman ${L.platform_seen}` : ""}`
      : "Data yang Anda isi";
  return {
    status,
    label: LABEL[status],
    headline: head,
    meaning,
    reasons: origInv.reasons,
    product: {
      name: productLabel(L.product),
      price: fmt(L.price),
      seller: L.seller,
      platform: src.platform || L.platform_seen,
      from_search: fromSearch, // the page itself could not be read: store data is likely missing
      source,
    },
    market: L.market_ref ? Object.fromEntries(Object.entries(L.market_ref).filter(([k]) => !k.startsWith("_"))) : null,
    facts,
    good: good.filter((g) => !hasBanned(g)).slice(0, 6),
    watch: watch.filter((w) => !hasBanned(w)).slice(0, 8),
    searched_for: L.search_terms ?? null,
    ignored_results: ignored,
    ignored_reasons: Object.entries(rejected).map(([why, n]) => `${n} karena ${why}`),
    tips: safetyTips(L, status),
  };
}

interface Claim {
  text: string;
  kind: string;
  evidence_ids: string[];
}
const C = (text: string, kind: string, ev: readonly (string | null | undefined)[] = []): Claim => ({ text, kind, evidence_ids: ev.filter((x): x is string => !!x) });

export function buildReport(ctx: Ctx, L: Listing, cands: Candidate[], rejected: Rejected, origInv: Investigation, meta: Meta, ranking: RankResult, summary: string): J {
  const ts = new Date().toISOString();
  const evAll = [...ctx.evidence.keys()].sort(byEvidenceNumber);
  const best = ranking.bestOverall;
  const offersOut = ranking.ranked.map((r) => {
    const o = r.offer;
    const mt = meta[o.offerId]!;
    const m = mt.match;
    return {
      offer_id: o.offerId,
      merchant: mt.merchant,
      url: mt.url,
      is_original: !!o.isOriginal,
      match_class: o.matchClass,
      matched: m ? m.matched : [],
      differing: m ? m.differing : [],
      unknown: m ? m.unknown : [],
      price: fmt(mt.price),
      shipping: fmt(mt.shipping),
      total_cost: fmt(mt.cost.total),
      is_minimum_estimate: mt.cost.is_minimum_estimate,
      risk_status: o.riskStatus,
      risk_label: LABEL[o.riskStatus],
      eligible: r.eligible,
      ineligible_reasons: r.reasons.map(reasonId),
      score: Math.round(r.score * 1000) / 1000,
      unknowns: r.unknowns,
      components: r.components,
      reputation: o.reputation ?? null,
      store_signals: mt.rep?.signals ?? [],
      evidence_id: mt.evidence_id,
      is_best: !!best && best.offer.offerId === o.offerId,
    };
  });
  const P = L.product;
  const ev0 = L.evidence_ids;
  const sign: Record<string, string> = { positive: "Sinyal positif: ", negative: "Perlu diwaspadai: " };
  const invClaims = origInv.indicators.length
    ? origInv.indicators.map((i) => C(sign[i.polarity] + i.explanation, i.evidence_ids.length ? "fact" : "user_provided", i.evidence_ids))
    : [C("Tidak ada bukti publik yang cukup untuk menilai penjual ini.", "unknown")];
  const unknowns = [...L.missing_information, ...origInv.limitations, ...L.limitations, ...L.reputation_notes];
  const storeClaims: Claim[] = [];
  const rowsData: [string, { text: string; status: string } | null][] = [
    ["Rating toko", L.store.rating],
    ["Jumlah penilaian toko", L.store.rating_count],
    ["Toko terjual/transaksi", L.store.sold],
    ["Label toko", L.store.label],
    ["Bergabung", L.store.joined],
    ["Lokasi toko", L.store.location],
    ["Rating produk", L.product_stats.rating],
    ["Jumlah ulasan produk", L.product_stats.review_count],
    ["Produk terjual", L.product_stats.sold],
  ];
  for (const [label, d] of rowsData) {
    if (!d) continue;
    const verified = d.status === "verified" && !!L.url_evidence_id;
    storeClaims.push(C(`${label}: ${d.text} (${statusText(L, d.status, STATUS_ID)})`, verified ? "fact" : "user_provided", verified ? [L.url_evidence_id] : ev0));
  }
  for (const [why, n] of Object.entries(rejected)) unknowns.push(`${n} hasil pencarian diabaikan: ${why}.`);
  if (!cands.length) unknowns.push("Tidak ditemukan penawaran alternatif yang harganya tertulis jelas di sumber.");
  if (offersOut.some((o) => o.is_minimum_estimate)) unknowns.push("Ongkos kirim/biaya lain belum diketahui untuk sebagian penawaran; total biaya adalah estimasi minimum.");
  const prem = ranking.priceOfBestVsCheapest ?? null;
  const altLines = cands.length
    ? cands.map((c) =>
        C(
          `${meta[c.offer_id]!.merchant}: ${rp(c.price)} (${MATCH_ID[c.match.matchClass]})` + (c.rep.signals.length ? `; data toko: ${c.rep.signals.join(", ")}` : ""),
          "fact",
          [c.evidence_id],
        ),
      )
    : [C("Belum ada alternatif yang ditemukan.", "unknown")];
  const hasEvidence = origInv.evidence_ids.length > 0 || cands.length > 0;
  const sellerClaims = L.seller
    ? C(`Penjual: ${L.seller}`, "user_provided", ev0)
    : C("Penjual: tidak diketahui", "unknown");
  const sec2 = L.seller_claims.length
    ? [
        C(`Harga yang tertera: ${rp(L.price)}` + (L.price_text ? ` (tertulis: ${L.price_text})` : ""), "user_provided", ev0),
        sellerClaims,
        C(`Penjual mencantumkan ${L.seller_claims.length} klaim tentang dirinya; semuanya tidak diverifikasi (lihat daftar klaim penjual).`, "user_provided", ev0),
      ]
    : [C(`Harga yang tertera: ${rp(L.price)}`, "user_provided", ev0), sellerClaims];
  const bestMeta = best ? meta[best.offer.offerId]! : null;
  const attrText = Object.entries(P)
    .filter(([k, v]) => v && ["brand", "model", "variant", "storage", "ram"].includes(k))
    .map(([, v]) => String(v))
    .join(", ");
  const nonOriginal = offersOut.filter((o) => !o.is_original && o.evidence_id);
  const sections: [number, string, Claim[]][] = [
    [1, "Ringkasan Eksekutif", [C(summary, hasEvidence ? "estimate" : "unknown", hasEvidence ? evAll.slice(0, 6) : [])]],
    [2, "Informasi Penawaran Awal", [...sec2, ...(storeClaims.length ? storeClaims : [C("Data toko (rating, ulasan, terjual, label) tidak ditemukan di sumber.", "unknown")])]],
    [3, "Identifikasi Produk", [C(`Merek/model/varian: ${attrText || "belum jelas"}; kondisi: ${COND_ID[P.condition] ?? P.condition}`, "user_provided", ev0)]],
    [4, "Investigasi Penjual", invClaims],
    [5, "Klasifikasi Risiko", [C(`Status: ${LABEL[origInv.status]}. Dasar: ${origInv.reasons.join("; ")}`, origInv.evidence_ids.length ? "fact" : "unknown", origInv.evidence_ids)]],
    [6, "Bukti dan Temuan", evAll.length ? [C(`${evAll.length} sumber dikumpulkan dalam misi ini (lihat daftar di bagian 16).`, "fact", evAll.slice(0, 1))] : [C("Tidak ada sumber yang terkumpul.", "unknown")]],
    [7, "Daftar Produk Alternatif", altLines],
    [
      8,
      "Perbandingan Kecocokan Produk",
      nonOriginal.length
        ? nonOriginal.map((o) =>
            C(
              `${o.merchant}: ${MATCH_ID[o.match_class] ?? o.match_class}; sama: ${o.matched.map((a) => ATTR_ID[a] ?? a).join(", ") || "-"}; ` +
                `beda: ${o.differing.map((a) => ATTR_ID[a] ?? a).join(", ") || "-"}; belum diketahui: ${o.unknown.map((a) => ATTR_ID[a] ?? a).join(", ") || "-"}`,
              "fact",
              [o.evidence_id],
            ),
          )
        : [C("Tidak ada alternatif untuk dibandingkan.", "unknown")],
    ],
    [
      9,
      "Perbandingan Harga",
      offersOut.map((o) => C(`${o.merchant}: total ${rp(o.total_cost)}` + (o.is_minimum_estimate ? " (estimasi minimum)" : ""), o.evidence_id ? "fact" : "user_provided", o.evidence_id ? [o.evidence_id] : ev0)),
    ],
    [
      10,
      "Perbandingan Kredibilitas Penjual",
      offersOut.map((o) => {
        const ids = meta[o.offer_id]!.inv.evidence_ids;
        return C(`${o.merchant}: ${o.risk_label}`, ids.length ? "fact" : "unknown", ids);
      }),
    ],
    [
      11,
      "Pembayaran dan Perlindungan Pembeli",
      [
        C(
          `Metode pembayaran diminta penjual awal: ${PAY_ID[L.payment_requested] ?? L.payment_requested}`,
          L.payment_requested !== "unknown" ? "user_provided" : "unknown",
          L.payment_requested !== "unknown" ? ev0 : [],
        ),
        C(
          origInv.payment_protection_documented === true
            ? "Perlindungan pembeli platform terdokumentasi."
            : origInv.payment_protection_documented === false
              ? "Tidak ada perlindungan pembeli yang terdokumentasi."
              : "Perlindungan pembeli belum dapat dipastikan.",
          origInv.payment_protection_documented ? "fact" : "unknown",
          origInv.payment_protection_documented ? origInv.evidence_ids : [],
        ),
      ],
    ],
    [
      12,
      "Pengiriman, Garansi, dan Retur",
      offersOut.map((o) => {
        const claims = meta[o.offer_id]!.claims ?? (o.is_original ? L.warranty_return_claims : []);
        return C(
          `${o.merchant}: ongkir ${o.shipping !== null ? rp(o.shipping) : "belum diketahui"}; garansi/retur: ${claims.join("; ") || "belum diketahui"}`,
          o.evidence_id ? "fact" : "user_provided",
          o.evidence_id ? [o.evidence_id] : ev0,
        );
      }),
    ],
    [
      13,
      "Rekomendasi Penawaran Terbaik",
      L.price_unknown
        ? [
            C(
              "Harga penawaran awal belum diketahui, jadi belum ada rekomendasi penawaran terbaik. Bandingkan harga final di aplikasi dengan daftar toko lain di laporan ini.",
              "unknown",
            ),
          ]
        : best && bestMeta
          ? [
              C(
                `Pilihan terbaik: ${bestMeta.merchant} dengan total ${rp(best.offer.totalCost)} (status ${LABEL[best.offer.riskStatus]}).`,
                "estimate",
                bestMeta.evidence_id ? [bestMeta.evidence_id] : ev0.length ? ev0 : evAll.slice(0, 1),
              ),
            ]
          : [C("Tidak ada penawaran yang layak direkomendasikan. Jangan lanjutkan pembayaran sebelum ada bukti tambahan.", "unknown")],
    ],
    [
      14,
      "Alasan Rekomendasi",
      L.price_unknown
        ? [C("Tidak ada rekomendasi karena harga penawaran awal belum diketahui.", "unknown")]
        : best
          ? [
              C(`Nilai tertinggi dari gabungan: ${scoreParts(best.components)}.`, "estimate", evAll.slice(0, 1)),
              ...(prem && prem.gt(0) ? [C(`Selisih harga dibanding pilihan termurah yang layak: ${rp(prem)}.`, "estimate", evAll.slice(0, 1))] : []),
            ]
          : [C("Tidak ada penawaran yang lolos syarat kecocokan dan risiko.", "unknown")],
    ],
    [15, "Batasan dan Hal yang Belum Diketahui", unknowns.length ? unknowns.map((u) => C(u, "unknown")) : [C("Tidak ada batasan tambahan yang tercatat.", "unknown")]],
    [16, "Sumber dan Waktu Pengecekan", evAll.length ? [C(`Terakhir dicek: ${ts}`, "fact", evAll.slice(0, 1))] : [C(`Terakhir dicek: ${ts}`, "unknown")]],
  ];
  return {
    type: "smart_purchase",
    generated_at: ts,
    summary,
    disclaimer: DISCLAIMER,
    risk: {
      status: origInv.status,
      label: LABEL[origInv.status],
      reasons: origInv.reasons,
      rule_trace: origInv.rule_trace,
      evidence_ids: origInv.evidence_ids,
      indicators: origInv.indicators,
    },
    seller_claims: L.seller_claims,
    offers: offersOut,
    sections: sections.map(([n, title, claims]) => ({ n, title, claims })),
    layout_version: 2,
    comparison: L.comparison ?? null,
    source_link: L.source_link,
    simple: buildSimple(L, origInv, rejected, ev0),
    evidence: evAll.map((i) => ctx.evidence.get(i)),
  };
}

export async function makeSummary(ctx: Ctx, origInv: Investigation, meta: Meta, nAlts: number, comparison: J | null | undefined): Promise<string> {
  const comp = comparison ?? {};
  const pick = (rows: J[]) =>
    rows.slice(0, 2).map((r) => ({ store: r.merchant, total_price: rp(r.total_cost), difference: (r.diff_sign === "-" ? "hemat " : "lebih mahal ") + rp(r.diff_rp) }));
  const total = meta.orig!.cost.total;
  const facts = {
    risk_status_original_offer: LABEL[origInv.status],
    risk_reasons: origInv.reasons,
    alternatives_found: nAlts,
    original_offer_price: total !== null ? rp(total) : null,
    cheaper_with_comparable_seller: pick(comp.cheaper ?? []),
    more_expensive_but_stronger: pick(comp.premium ?? []),
  };
  const ch = (comp.cheaper ?? [])[0];
  const fallback =
    `Penawaran awal berstatus ${LABEL[origInv.status]} berdasarkan bukti publik yang ditemukan. Ditemukan ${nAlts} penawaran lain. ` +
    (ch
      ? `Pilihan lebih murah dengan penjual sebanding: ${ch.merchant} (total ${rp(ch.total_cost)}).`
      : "Belum ditemukan pilihan lebih murah dengan penjual sebanding; bayar hanya lewat cara yang terlindungi.");
  try {
    const raw = await ctx.llmJson(
      "summary",
      'Write a 3-4 sentence neutral summary in simple everyday Indonesian for a non-technical shopper, using ONLY the facts JSON. Write prices exactly as given (e.g. "Rp 6.107.500"); never write "IDR" or raw numbers. Use "penjual"/"toko" (not "merchant"), "penawaran" (not "offer"), and no other English words. Never say a seller is safe, verified, guaranteed, or a scammer. Return {"summary": string}.',
      untrusted(JSON.stringify(facts)),
    );
    const t = String(raw.summary ?? "").trim();
    if (t.length >= 40 && t.length <= 900 && !hasBanned(t)) return t;
  } catch {
    /* the fallback is a complete summary */
  }
  return fallback;
}
