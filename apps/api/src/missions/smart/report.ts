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
import { disclaimer, hasBanned } from "../../pipeline/validator.js";
import { bi, tx } from "../../lib/i18n.js";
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

const COMP_ID: Record<string, string> = bi(
  {
    match: "kecocokan produk",
    credibility: "bukti tentang penjual",
    safety: "keamanan pembayaran",
    price: "harga",
    after_sales: "garansi/retur",
    reputation: "reputasi toko di marketplace",
  } as Record<string, string>,
  {
    match: "product match",
    credibility: "evidence about the seller",
    safety: "payment safety",
    price: "price",
    after_sales: "warranty/returns",
    reputation: "store reputation on the marketplace",
  },
);

/** 'kecocokan produk 100% (bobot 25%), ...' - a score is never shown without what it is made of. */
export function scoreParts(comp: Record<string, number | null>): string {
  return Object.entries(comp)
    .filter(([k]) => k in COMP_ID)
    .map(
      ([k, v]) =>
        `${COMP_ID[k]} ${v === null ? tx("belum diketahui", "not known yet") : `${Math.round(v * 100)}%`} (${tx("bobot", "weight")} ${Math.round(DEFAULT_WEIGHTS[k as keyof typeof DEFAULT_WEIGHTS] * 100)}%)`,
    )
    .join(", ");
}

const HEADLINE_ID: Record<RiskStatus, [string, string]> = {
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
const HEADLINE_EN: Record<RiskStatus, [string, string]> = {
  [LOWER_RISK]: [
    "No serious warning signs found",
    "In the sources we checked, this seller has a consistent track record and payment is protected. " +
      "Still follow the safety steps below, because no check is perfect.",
  ],
  [CAUTION]: ["Worth considering, but be careful", "We found a few things that are unclear or worth watching. Read the points below before you pay."],
  [HIGH_RISK]: ["Better not to pay yet", "We found serious warning signs from several sources. Consider buying from another, clearer store."],
  [INSUFFICIENT]: [
    "Not enough data to assess this seller yet",
    "We could not find enough information about this seller online yet. That does not mean the seller is bad, " +
      "but you should be more careful and use a protected way to pay.",
  ],
};

function insufficientMeaning(inv: Investigation): string {
  const causes: string[] = [];
  if (!inv.identity_resolved) {
    causes.push(tx("identitas toko belum bisa dicocokkan dengan bukti publik", "the store identity could not be matched to public evidence"));
  }
  if (inv.independent_sources < 2) {
    causes.push(
      tx(
        `baru ada ${inv.independent_sources} sumber independen yang bisa dikaitkan dengan toko ini`,
        `only ${inv.independent_sources} independent source${inv.independent_sources === 1 ? "" : "s"} could be linked to this store`,
      ),
    );
  }
  const because = causes.join(tx(" dan ", " and "));
  return tx(
    `Penilaian ini belum cukup karena ${because}. Untuk menilai penjual, identitasnya perlu jelas dan didukung minimal 2 sumber independen. Ini bukan bukti bahwa penjualnya buruk.`,
    `There is not enough information to assess this seller because ${because}. An assessment needs a clear identity supported by at least 2 independent sources. This does not mean the seller is bad.`,
  );
}

const FACT_ROWS: [string, string, string | null][] = [
  ["Nama toko", "Store name", null],
  ["Rating toko", "Store rating", "s.rating"],
  ["Jumlah penilaian toko", "Store review count", "s.rating_count"],
  ["Label toko", "Store label", "s.label"],
  ["Toko terjual", "Store sales", "s.sold"],
  ["Bergabung", "Joined", "s.joined"],
  ["Lokasi", "Location", "s.location"],
  ["Rating produk", "Product rating", "p.rating"],
  ["Jumlah ulasan produk", "Product review count", "p.review_count"],
  ["Produk terjual", "Product sales", "p.sold"],
];
const SELLER_SOURCE: Record<string, string> = bi(
  {
    page: "Terbaca dari halaman toko",
    link: "Dari tautan (belum dicek)",
    screenshot: "Dari screenshot (belum dicek)",
    search: "Dari hasil pencarian (belum dicek)",
    manual: "Diisi Anda (belum dicek)",
    listing: "Dari iklan (belum dicek)",
  } as Record<string, string>,
  {
    page: "Read from the store page",
    link: "From the link (not checked)",
    screenshot: "From the screenshot (not checked)",
    search: "From search results (not checked)",
    manual: "Entered by you (not checked)",
    listing: "From the ad (not checked)",
  },
);
const SIMPLE_STATUS: Record<string, string> = bi(
  {
    verified: "Terbaca dari halaman toko",
    unverified: "Dari screenshot (belum dicek)",
    user_provided: "Diisi Anda (belum dicek)",
  } as Record<string, string>,
  {
    verified: "Read from the store page",
    unverified: "From the screenshot (not checked)",
    user_provided: "Entered by you (not checked)",
  },
);

export function statusText(L: Listing, status: string, table: Record<string, string>): string {
  if (status === "unverified" && L.data_source === "search") {
    return table === SIMPLE_STATUS
      ? tx("Dari hasil pencarian (belum dicek)", "From search results (not checked)")
      : tx("dari hasil mesin pencari, belum dapat diverifikasi", "from search engine results, not verifiable yet");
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
  if (status === HIGH_RISK) {
    tips.push(
      tx(
        "Tunda pembayaran. Jika sudah terlanjur transfer, segera hubungi bank Anda dan simpan semua bukti.",
        "Hold off on paying. If you have already transferred money, contact your bank right away and keep all evidence.",
      ),
    );
  }
  if (["bank_transfer", "ewallet", "other"].includes(L.payment_requested)) {
    tips.push(
      tx(
        "Penjual meminta pembayaran langsung (di luar aplikasi). Pembayaran seperti ini tidak dilindungi jika barang tidak dikirim.",
        "The seller asks for direct payment (outside the app). Payments like this are not protected if the item is never sent.",
      ),
    );
  }
  if (src.kind === "marketplace") {
    tips.push(
      ...tx(
        [
          `Bayar hanya lewat tombol beli/checkout resmi ${plat}, jangan transfer langsung ke rekening penjual.`,
          "Jangan mau diajak pindah ke WhatsApp atau chat lain untuk bertransaksi.",
          "Cek lagi varian (ukuran, warna, kapasitas) sebelum checkout.",
          "Baca kebijakan retur dan garansi di halaman produk.",
          "Rekam video saat membuka paket, sebagai bukti jika ada masalah.",
        ],
        [
          `Pay only through ${plat}'s official buy/checkout button; never transfer straight to the seller's account.`,
          "Do not agree to move to WhatsApp or another chat to complete the deal.",
          "Double-check the variant (size, colour, capacity) before checkout.",
          "Read the return and warranty policy on the product page.",
          "Record a video while unboxing, as evidence if something is wrong.",
        ],
      ),
    );
    if (!Object.values(L.store).some(Boolean)) {
      tips.push(
        tx(
          `Data toko tidak terbaca otomatis. Sebelum membayar, buka halaman toko di aplikasi ${plat} dan cek sendiri: ` +
            "rating toko, jumlah penilaian, jumlah terjual, dan sudah berapa lama toko bergabung.",
          `The store's data could not be read automatically. Before paying, open the store page in the ${plat} app and check yourself: ` +
            "store rating, number of reviews, units sold, and how long the store has been on the platform.",
        ),
      );
    }
  } else {
    tips.push(
      ...tx(
        [
          "Minta foto atau video produk terbaru dengan tulisan nama Anda dan tanggal hari ini.",
          "Cek nomor rekening atau nomor HP penjual di cekrekening.id sebelum transfer.",
          "Utamakan COD, rekening bersama (rekber) tepercaya, atau checkout di marketplace.",
          'Jangan transfer DP hanya karena didesak "stok terakhir" atau "promo hari ini".',
          "Simpan semua bukti percakapan dan pembayaran.",
        ],
        [
          "Ask for a recent photo or video of the product with your name and today's date written next to it.",
          "Check the seller's bank account or phone number at cekrekening.id before transferring.",
          "Prefer COD, a trusted escrow service (rekber), or a marketplace checkout.",
          'Do not pay a deposit just because you are pushed with "last stock" or "today-only promo".',
          "Keep all evidence of the conversation and payment.",
        ],
      ),
    );
  }
  return tips;
}

/** Plain-language summary for non-experts, built from structured data in code. */
export function buildSimple(L: Listing, origInv: Investigation, rejected: Rejected, ev0: string[]): J {
  const status = origInv.status;
  const [head, baseMeaning] = tx(HEADLINE_ID, HEADLINE_EN)[status];
  const meaning = status === INSUFFICIENT ? insufficientMeaning(origInv) : baseMeaning;
  const notFound = tx("Tidak ditemukan", "Not found");
  const facts = FACT_ROWS.map(([labelId, labelEn, key]) => {
    const label = tx(labelId, labelEn);
    if (key === null) {
      const ss = L.seller_source;
      return {
        label,
        value: L.seller || notFound,
        status: L.seller ? (ss === "page" && L.url_evidence_id ? "verified" : "user_provided") : "not_found",
        status_text: L.seller ? SELLER_SOURCE[ss ?? ""] ?? tx("Dari iklan", "From the ad") : notFound,
      };
    }
    const d = field(L, key);
    return {
      label,
      value: d ? d.text : notFound,
      status: d ? d.status : "not_found",
      status_text: d ? statusText(L, d.status, SIMPLE_STATUS) : notFound,
    };
  });
  const good = origInv.indicators.filter((i) => i.polarity === "positive").map((i) => i.explanation);
  if (origInv.payment_protection_documented === true) {
    good.push(tx("Pembayaran lewat platform (dana ditahan platform sampai barang diterima).", "Payment through the platform (the platform holds the money until the item arrives)."));
  }
  const watch = origInv.indicators.filter((i) => i.polarity === "negative").map((i) => i.explanation);
  if (status === INSUFFICIENT) {
    watch.push(tx("Informasi tentang penjual ini di internet masih sedikit, jadi belum bisa dinilai dengan yakin.", "There is still little information about this seller online, so it cannot be assessed with confidence."));
  }
  if (!origInv.payment_protection_documented && status !== HIGH_RISK) {
    watch.push(tx("Belum terlihat bahwa pembayaran ini dilindungi oleh platform.", "There is no sign yet that this payment is protected by a platform."));
  }
  if (L.source_link.kind === "social") {
    watch.push(tx("Iklan dari media sosial tidak punya rating toko atau jumlah terjual yang bisa dicek.", "Social media ads have no store rating or sales count to check."));
  }
  if (L.price_unknown) {
    watch.unshift(
      tx(
        "Harga listing ini tidak terbaca otomatis. Cek harga final di aplikasi, lalu bandingkan dengan harga pasar di bawah.",
        "This listing's price could not be read automatically. Check the final price in the app, then compare it with the market price below.",
      ),
    );
  }
  watch.push(...L.reputation_notes.filter((n) => n.includes("tidak dihitung") || n.includes("not counted")));
  const ignored = Object.values(rejected).reduce((a, b) => a + b, 0);
  const src = L.source_link;
  const fromSearch = L.data_source === "search";
  const source = src.platform
    ? tx(`Tautan ${src.platform}`, `${src.platform} link`) + (fromSearch ? tx(" (dibaca dari hasil pencarian)", " (read from search results)") : "")
    : ev0.length
      ? L.platform_seen
        ? tx(`Screenshot halaman ${L.platform_seen}`, `Screenshot of a ${L.platform_seen} page`)
        : "Screenshot"
      : tx("Data yang Anda isi", "Data you entered");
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
    ignored_reasons: Object.entries(rejected).map(([why, n]) => tx(`${n} karena ${why}`, `${n} because ${why}`)),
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
  const sign: Record<string, string> = tx({ positive: "Sinyal positif: ", negative: "Perlu diwaspadai: " }, { positive: "Positive signal: ", negative: "Watch out: " });
  const invClaims = origInv.indicators.length
    ? origInv.indicators.map((i) => C(sign[i.polarity] + i.explanation, i.evidence_ids.length ? "fact" : "user_provided", i.evidence_ids))
    : [C(tx("Tidak ada bukti publik yang cukup untuk menilai penjual ini.", "There is not enough public evidence to assess this seller."), "unknown")];
  const unknowns = [...L.missing_information, ...origInv.limitations, ...L.limitations, ...L.reputation_notes];
  const storeClaims: Claim[] = [];
  const rowsData: [string, { text: string; status: string } | null][] = [
    [tx("Rating toko", "Store rating"), L.store.rating],
    [tx("Jumlah penilaian toko", "Store review count"), L.store.rating_count],
    [tx("Toko terjual/transaksi", "Store sales/transactions"), L.store.sold],
    [tx("Label toko", "Store label"), L.store.label],
    [tx("Bergabung", "Joined"), L.store.joined],
    [tx("Lokasi toko", "Store location"), L.store.location],
    [tx("Rating produk", "Product rating"), L.product_stats.rating],
    [tx("Jumlah ulasan produk", "Product review count"), L.product_stats.review_count],
    [tx("Produk terjual", "Product sales"), L.product_stats.sold],
  ];
  for (const [label, d] of rowsData) {
    if (!d) continue;
    const verified = d.status === "verified" && !!L.url_evidence_id;
    storeClaims.push(C(`${label}: ${d.text} (${statusText(L, d.status, STATUS_ID)})`, verified ? "fact" : "user_provided", verified ? [L.url_evidence_id] : ev0));
  }
  for (const [why, n] of Object.entries(rejected)) unknowns.push(tx(`${n} hasil pencarian diabaikan: ${why}.`, `${n} search results ignored: ${why}.`));
  if (!cands.length) unknowns.push(tx("Tidak ditemukan penawaran alternatif yang harganya tertulis jelas di sumber.", "No alternative offers with a clearly stated price were found in the sources."));
  if (offersOut.some((o) => o.is_minimum_estimate)) {
    unknowns.push(tx("Ongkos kirim/biaya lain belum diketahui untuk sebagian penawaran; total biaya adalah estimasi minimum.", "Shipping/other costs are not known for some offers; the total cost is a minimum estimate."));
  }
  const prem = ranking.priceOfBestVsCheapest ?? null;
  const altLines = cands.length
    ? cands.map((c) =>
        C(
          `${meta[c.offer_id]!.merchant}: ${rp(c.price)} (${MATCH_ID[c.match.matchClass]})` + (c.rep.signals.length ? tx("; data toko: ", "; store data: ") + c.rep.signals.join(", ") : ""),
          "fact",
          [c.evidence_id],
        ),
      )
    : [C(tx("Belum ada alternatif yang ditemukan.", "No alternatives found yet."), "unknown")];
  const hasEvidence = origInv.evidence_ids.length > 0 || cands.length > 0;
  const sellerClaims = L.seller
    ? C(tx(`Penjual: ${L.seller}`, `Seller: ${L.seller}`), "user_provided", ev0)
    : C(tx("Penjual: tidak diketahui", "Seller: unknown"), "unknown");
  const sec2 = L.seller_claims.length
    ? [
        C(tx(`Harga yang tertera: ${rp(L.price)}`, `Listed price: ${rp(L.price)}`) + (L.price_text ? tx(` (tertulis: ${L.price_text})`, ` (written: ${L.price_text})`) : ""), "user_provided", ev0),
        sellerClaims,
        C(
          tx(
            `Penjual mencantumkan ${L.seller_claims.length} klaim tentang dirinya; semuanya tidak diverifikasi (lihat daftar klaim penjual).`,
            `The seller lists ${L.seller_claims.length} claims about itself; none are verified (see the list of seller claims).`,
          ),
          "user_provided",
          ev0,
        ),
      ]
    : [C(tx(`Harga yang tertera: ${rp(L.price)}`, `Listed price: ${rp(L.price)}`), "user_provided", ev0), sellerClaims];
  const bestMeta = best ? meta[best.offer.offerId]! : null;
  const attrText = Object.entries(P)
    .filter(([k, v]) => v && ["brand", "model", "variant", "storage", "ram"].includes(k))
    .map(([, v]) => String(v))
    .join(", ");
  const nonOriginal = offersOut.filter((o) => !o.is_original && o.evidence_id);
  const sections: [number, string, Claim[]][] = [
    [1, tx("Ringkasan Eksekutif", "Executive Summary"), [C(summary, hasEvidence ? "estimate" : "unknown", hasEvidence ? evAll.slice(0, 6) : [])]],
    [
      2,
      tx("Informasi Penawaran Awal", "Original Offer Details"),
      [...sec2, ...(storeClaims.length ? storeClaims : [C(tx("Data toko (rating, ulasan, terjual, label) tidak ditemukan di sumber.", "Store data (rating, reviews, sales, label) was not found in the source."), "unknown")])],
    ],
    [
      3,
      tx("Identifikasi Produk", "Product Identification"),
      [
        C(
          tx(
            `Merek/model/varian: ${attrText || "belum jelas"}; kondisi: ${COND_ID[P.condition] ?? P.condition}`,
            `Brand/model/variant: ${attrText || "unclear"}; condition: ${COND_ID[P.condition] ?? P.condition}`,
          ),
          "user_provided",
          ev0,
        ),
      ],
    ],
    [4, tx("Investigasi Penjual", "Seller Investigation"), invClaims],
    [
      5,
      tx("Klasifikasi Risiko", "Risk Classification"),
      [C(tx(`Status: ${LABEL[origInv.status]}. Dasar: ${origInv.reasons.join("; ")}`, `Status: ${LABEL[origInv.status]}. Basis: ${origInv.reasons.join("; ")}`), origInv.evidence_ids.length ? "fact" : "unknown", origInv.evidence_ids)],
    ],
    [
      6,
      tx("Bukti dan Temuan", "Evidence and Findings"),
      evAll.length
        ? [C(tx(`${evAll.length} sumber dikumpulkan dalam misi ini (lihat daftar di bagian 16).`, `${evAll.length} sources collected in this mission (see the list in section 16).`), "fact", evAll.slice(0, 1))]
        : [C(tx("Tidak ada sumber yang terkumpul.", "No sources were collected."), "unknown")],
    ],
    [7, tx("Daftar Produk Alternatif", "Alternative Products"), altLines],
    [
      8,
      tx("Perbandingan Kecocokan Produk", "Product Match Comparison"),
      nonOriginal.length
        ? nonOriginal.map((o) =>
            C(
              `${o.merchant}: ${MATCH_ID[o.match_class] ?? o.match_class}; ${tx("sama", "same")}: ${o.matched.map((a) => ATTR_ID[a] ?? a).join(", ") || "-"}; ` +
                `${tx("beda", "different")}: ${o.differing.map((a) => ATTR_ID[a] ?? a).join(", ") || "-"}; ${tx("belum diketahui", "unknown")}: ${o.unknown.map((a) => ATTR_ID[a] ?? a).join(", ") || "-"}`,
              "fact",
              [o.evidence_id],
            ),
          )
        : [C(tx("Tidak ada alternatif untuk dibandingkan.", "No alternatives to compare."), "unknown")],
    ],
    [
      9,
      tx("Perbandingan Harga", "Price Comparison"),
      offersOut.map((o) =>
        C(`${o.merchant}: total ${rp(o.total_cost)}` + (o.is_minimum_estimate ? tx(" (estimasi minimum)", " (minimum estimate)") : ""), o.evidence_id ? "fact" : "user_provided", o.evidence_id ? [o.evidence_id] : ev0),
      ),
    ],
    [
      10,
      tx("Perbandingan Kredibilitas Penjual", "Seller Credibility Comparison"),
      offersOut.map((o) => {
        const ids = meta[o.offer_id]!.inv.evidence_ids;
        return C(`${o.merchant}: ${o.risk_label}`, ids.length ? "fact" : "unknown", ids);
      }),
    ],
    [
      11,
      tx("Pembayaran dan Perlindungan Pembeli", "Payment and Buyer Protection"),
      [
        C(
          tx("Metode pembayaran diminta penjual awal: ", "Payment method requested by the original seller: ") + (PAY_ID[L.payment_requested] ?? L.payment_requested),
          L.payment_requested !== "unknown" ? "user_provided" : "unknown",
          L.payment_requested !== "unknown" ? ev0 : [],
        ),
        C(
          origInv.payment_protection_documented === true
            ? tx("Perlindungan pembeli platform terdokumentasi.", "Platform buyer protection is documented.")
            : origInv.payment_protection_documented === false
              ? tx("Tidak ada perlindungan pembeli yang terdokumentasi.", "No buyer protection is documented.")
              : tx("Perlindungan pembeli belum dapat dipastikan.", "Buyer protection cannot be confirmed yet."),
          origInv.payment_protection_documented ? "fact" : "unknown",
          origInv.payment_protection_documented ? origInv.evidence_ids : [],
        ),
      ],
    ],
    [
      12,
      tx("Pengiriman, Garansi, dan Retur", "Shipping, Warranty, and Returns"),
      offersOut.map((o) => {
        const claims = meta[o.offer_id]!.claims ?? (o.is_original ? L.warranty_return_claims : []);
        return C(
          tx(
            `${o.merchant}: ongkir ${o.shipping !== null ? rp(o.shipping) : "belum diketahui"}; garansi/retur: ${claims.join("; ") || "belum diketahui"}`,
            `${o.merchant}: shipping ${o.shipping !== null ? rp(o.shipping) : "not known yet"}; warranty/returns: ${claims.join("; ") || "not known yet"}`,
          ),
          o.evidence_id ? "fact" : "user_provided",
          o.evidence_id ? [o.evidence_id] : ev0,
        );
      }),
    ],
    [
      13,
      tx("Rekomendasi Penawaran Terbaik", "Best Offer Recommendation"),
      L.price_unknown
        ? [
            C(
              tx(
                "Harga penawaran awal belum diketahui, jadi belum ada rekomendasi penawaran terbaik. Bandingkan harga final di aplikasi dengan daftar toko lain di laporan ini.",
                "The original offer's price is not known, so there is no best-offer recommendation yet. Compare the final price in the app with the other stores in this report.",
              ),
              "unknown",
            ),
          ]
        : best && bestMeta
          ? [
              C(
                tx(
                  `Pilihan terbaik: ${bestMeta.merchant} dengan total ${rp(best.offer.totalCost)} (status ${LABEL[best.offer.riskStatus]}).`,
                  `Best choice: ${bestMeta.merchant} at a total of ${rp(best.offer.totalCost)} (status ${LABEL[best.offer.riskStatus]}).`,
                ),
                "estimate",
                bestMeta.evidence_id ? [bestMeta.evidence_id] : ev0.length ? ev0 : evAll.slice(0, 1),
              ),
            ]
          : [C(tx("Tidak ada penawaran yang layak direkomendasikan. Jangan lanjutkan pembayaran sebelum ada bukti tambahan.", "No offer is good enough to recommend. Do not go ahead with payment until there is more evidence."), "unknown")],
    ],
    [
      14,
      tx("Alasan Rekomendasi", "Reasons for the Recommendation"),
      L.price_unknown
        ? [C(tx("Tidak ada rekomendasi karena harga penawaran awal belum diketahui.", "No recommendation because the original offer's price is not known."), "unknown")]
        : best
          ? [
              C(tx(`Nilai tertinggi dari gabungan: ${scoreParts(best.components)}.`, `Highest combined score from: ${scoreParts(best.components)}.`), "estimate", evAll.slice(0, 1)),
              ...(prem && prem.gt(0)
                ? [C(tx(`Selisih harga dibanding pilihan termurah yang layak: ${rp(prem)}.`, `Price difference versus the cheapest acceptable option: ${rp(prem)}.`), "estimate", evAll.slice(0, 1))]
                : []),
            ]
          : [C(tx("Tidak ada penawaran yang lolos syarat kecocokan dan risiko.", "No offer passed the match and risk requirements."), "unknown")],
    ],
    [
      15,
      tx("Batasan dan Hal yang Belum Diketahui", "Limitations and Unknowns"),
      unknowns.length ? unknowns.map((u) => C(u, "unknown")) : [C(tx("Tidak ada batasan tambahan yang tercatat.", "No further limitations recorded."), "unknown")],
    ],
    [
      16,
      tx("Sumber dan Waktu Pengecekan", "Sources and Time of Check"),
      evAll.length ? [C(tx(`Terakhir dicek: ${ts}`, `Last checked: ${ts}`), "fact", evAll.slice(0, 1))] : [C(tx(`Terakhir dicek: ${ts}`, `Last checked: ${ts}`), "unknown")],
    ],
  ];
  return {
    type: "smart_purchase",
    generated_at: ts,
    summary,
    disclaimer: disclaimer(),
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
    rows.slice(0, 2).map((r) => ({ store: r.merchant, total_price: rp(r.total_cost), difference: (r.diff_sign === "-" ? tx("hemat ", "saves ") : tx("lebih mahal ", "costs more by ")) + rp(r.diff_rp) }));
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
  const fallback = tx(
    `Penawaran awal berstatus ${LABEL[origInv.status]} berdasarkan bukti publik yang ditemukan. Ditemukan ${nAlts} penawaran lain. ` +
      (ch
        ? `Pilihan lebih murah dengan penjual sebanding: ${ch.merchant} (total ${rp(ch.total_cost)}).`
        : "Belum ditemukan pilihan lebih murah dengan penjual sebanding; bayar hanya lewat cara yang terlindungi."),
    `The original offer is rated ${LABEL[origInv.status]} based on the public evidence found. ${nAlts} other offers were found. ` +
      (ch
        ? `A cheaper option with a comparable seller: ${ch.merchant} (total ${rp(ch.total_cost)}).`
        : "No cheaper option with a comparable seller was found yet; pay only through a protected method."),
  );
  try {
    const raw = await ctx.llmJson(
      "summary",
      tx(
        'Write a 3-4 sentence neutral summary in simple everyday Indonesian for a non-technical shopper, using ONLY the facts JSON. Write prices exactly as given (e.g. "Rp 6.107.500"); never write "IDR" or raw numbers. Use "penjual"/"toko" (not "merchant"), "penawaran" (not "offer"), and no other English words. Never say a seller is safe, verified, guaranteed, or a scammer. Return {"summary": string}.',
        'Write a 3-4 sentence neutral summary in simple everyday English for a non-technical shopper, using ONLY the facts JSON. Write prices exactly as given (e.g. "Rp 6.107.500"); never write "IDR" or convert currencies. Say "seller"/"store" and "offer". Never say a seller is safe, verified, guaranteed, or a scammer. Return {"summary": string}.',
      ),
      untrusted(JSON.stringify(facts)),
    );
    const t = String(raw.summary ?? "").trim();
    if (t.length >= 40 && t.length <= 900 && !hasBanned(t)) return t;
  } catch {
    /* the fallback is a complete summary */
  }
  return fallback;
}
