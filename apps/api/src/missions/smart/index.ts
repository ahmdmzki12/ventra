import { calc, Decimal, indicator, priceVsMarket, rankOffers, type Indicator, type Offer, type RankResult } from "@ventra/core";
import type { Ctx } from "../../pipeline/ctx.js";
import type { PipelineResult } from "../../pipeline/runner.js";
import { runAgent } from "./agent.js";
import { stepAlternatives, type Candidate, type Rejected } from "./alternatives.js";
import { tx } from "../../lib/i18n.js";
import { domain, rp as rpOf, skipSeller, sortIds } from "./common.js";
import { phaseListing, type Listing, type Rep } from "./listing.js";
import { buildComparison, buildReport, makeSummary, type Cost, type Meta } from "./report.js";
import { altJob, investigate, listingReputation as listingRep, priceAboveMarket, scores, uncheckedInvestigation, type InvestigateOptions, type Investigation } from "./seller.js";

export interface SmartResult {
  L: Listing;
  cands: Candidate[];
  rejected: Rejected;
  origInv: Investigation;
  meta: Meta;
  ranking: RankResult;
}

/** Fixed order (also the fallback when the AI agent cannot run). */
export async function runSmartPurchase(ctx: Ctx): Promise<SmartResult> {
  const { L, rep } = await phaseListing(ctx);
  const { cands, rejected } = await ctx.task("alternatives", "Mencari produk yang sama di toko lain", () => stepAlternatives(ctx, L));
  return finishSmartPurchase(ctx, L, rep, cands, rejected);
}

/**
 * Seller check of the listing itself + cost comparison. altInvs: alternative sellers already checked by the AI agent
 * (null = pick the first 3, the fixed pipeline).
 */
export async function finishSmartPurchase(
  ctx: Ctx,
  L: Listing,
  rep: Rep,
  cands: Candidate[],
  rejected: Rejected,
  altInvsIn: Record<string, Investigation> | null = null,
): Promise<SmartResult> {
  const inp = ctx.m.input;
  const repExpl = { ...rep.expl };
  const { origInv, altInvs } = await ctx.task("seller", "Memeriksa penjual dari bukti publik", async () => {
    const comp = cands.filter((c) => c.match.matchClass === "identical");
    let pst: ReturnType<typeof priceVsMarket> | null = null;
    let pev: string[] = [];
    const doms = new Set(comp.map((c) => domain(c.url)));
    if (L.price !== null && doms.size >= 2) {
      pst = priceVsMarket(L.price, comp.map((c) => c.price));
      pev = comp.map((c) => c.evidence_id);
    }
    const extra: Indicator[] = [];
    if (pst === "negative") extra.push(indicator("price_far_below_market", "negative", "medium", pev, doms.size));
    const sameKind = cands.filter((c) => ["identical", "equivalent", "possible"].includes(c.match.matchClass));
    let above = priceAboveMarket(L.price, sameKind.map((c) => c.price));
    const ref = L.market_ref;
    if (above) {
      extra.push(
        indicator(
          "price_far_above_market",
          "negative",
          "low",
          [...L.evidence_ids, ...sameKind.slice(0, 3).map((c) => c.evidence_id)],
          new Set(sameKind.map((c) => domain(c.url))).size,
        ),
      );
    } else if (sameKind.length < 3 && ref && (above = priceAboveMarket(L.price, ref._prices.map((x) => new Decimal(x))))) {
      const refIds = ref.evidence_ids;
      extra.push(
        indicator(
          "price_far_above_market",
          "negative",
          "low",
          [...L.evidence_ids, ...refIds.slice(0, 3)],
          new Set(refIds.filter((i) => ctx.evidence.has(i)).map((i) => domain(ctx.evidence.get(i)!.source_url))).size,
        ),
      );
    }
    if (above) {
      repExpl.price_far_above_market =
        tx(
          `Harga ${rpOf(L.price)} jauh di atas harga produk sejenis di toko lain (harga tengah ${rpOf(above)}). ` +
            "Bisa jadi harga pancingan atau salah ketik; tanyakan harga final sebelum membayar.",
          `The price ${rpOf(L.price)} is far above similar products at other stores (median ${rpOf(above)}). ` +
            "It may be a bait price or a typo; ask for the final price before paying.",
        );
    }
    if (["bank_transfer", "ewallet", "other"].includes(L.payment_requested)) {
      extra.push(indicator("off_platform_payment_requested", "negative", "medium", [...L.evidence_ids], 1));
    }
    if (L.urgency_language.length) extra.push(indicator("urgency_pressure_language", "negative", "low", [...L.evidence_ids], 1));
    extra.push(...rep.inds);
    // an offer on a marketplace page paid through that platform's checkout is covered by its buyer protection
    const hint =
      L.source_link.kind === "marketplace" && L.url_evidence_id && ["unknown", "marketplace_checkout"].includes(L.payment_requested) ? [L.url_evidence_id] : null;
    // the original seller and up to 3 alternative sellers are checked at the same time
    const jobs = new Map<string, InvestigateOptions>();
    if (altInvsIn === null) {
      for (const c of cands) {
        if (jobs.size >= 3) break;
        if (jobs.has(c.merchant) || skipSeller(c.merchant)) continue;
        jobs.set(c.merchant, altJob(c, cands));
      }
    }
    const [orig, ...alts] = await Promise.all([
      investigate(ctx, L.seller, {
        nQueries: 3,
        extra,
        priceStatus: pst,
        extraExpl: repExpl,
        protectionHint: hint,
        platform: L.source_link.kind === "marketplace" ? L.source_link.platform : null,
      }),
      ...[...jobs].map(([name, o]) => investigate(ctx, name, o)),
    ]);
    const all: Record<string, Investigation> = { ...(altInvsIn ?? {}) };
    [...jobs.keys()].forEach((name, i) => (all[name] = alts[i]!));
    // indicators built in code (not from searches) carry user-provided evidence; keep their ids in the report
    orig!.evidence_ids = sortIds([...orig!.evidence_ids, ...extra.flatMap((i) => i.evidenceIds)]);
    return { origInv: orig!, altInvs: all };
  });
  const out = await ctx.task("compare", "Menghitung total biaya dan membandingkan penawaran", async () => {
    const origCost: Cost =
      L.price !== null ? calc.totalEstimatedCost(L.price, L.shipping_cost) : { total: null, is_minimum_estimate: true, unknown_components: ["price"] };
    const [cr, sf, af] = scores(origInv, L.warranty_return_claims);
    const offers: Offer[] = [
      {
        offerId: "orig",
        matchClass: "identical",
        riskStatus: origInv.status,
        totalCost: origCost.total,
        availability: "unknown",
        credibility: cr,
        safety: sf,
        afterSales: af,
        isOriginal: true,
        reputation: listingRep(L),
      },
    ];
    const meta: Meta = {
      orig: {
        merchant: L.seller || "Penawaran awal",
        url: inp.url ? String(inp.url) : null,
        match: null,
        cost: origCost,
        price: L.price,
        shipping: L.shipping_cost,
        inv: origInv,
        evidence_id: null,
      },
    };
    for (const c of cands) {
      const inv = altInvs[c.merchant] ?? uncheckedInvestigation();
      const cost = calc.totalEstimatedCost(c.price, c.shipping);
      const [a, b, d] = scores(inv, c.claims);
      offers.push({
        offerId: c.offer_id,
        matchClass: c.match.matchClass,
        riskStatus: inv.status,
        totalCost: cost.total,
        availability: c.availability,
        credibility: a,
        safety: b,
        afterSales: d,
        isOriginal: false,
        reputation: c.rep.score,
      });
      meta[c.offer_id] = {
        merchant: c.merchant,
        url: c.url,
        match: c.match,
        cost,
        price: c.price,
        shipping: c.shipping,
        inv,
        evidence_id: c.evidence_id,
        claims: c.claims,
        payment_text: c.payment_text,
        rep: c.rep,
      };
    }
    const ranking = rankOffers(offers, !!inp.allow_equivalent);
    L.comparison = buildComparison(ctx, L, cands, origInv, origCost, meta);
    return { meta, ranking };
  });
  return { L, cands, rejected, origInv, ...out };
}


/** The smart_purchase mission: agent (function calling) when available, fixed order otherwise; then the report. */
export async function smartPurchasePipeline(ctx: Ctx): Promise<PipelineResult> {
  const useAgent = ctx.s.SMART_AGENT && typeof ctx.prov.llm?.toolTurn === "function";
  const r = useAgent ? await runAgent(ctx) : await runSmartPurchase(ctx);
  const report = await ctx.task("report", "Menyusun laporan", async () => {
    const summary = await makeSummary(ctx, r.origInv, r.meta, r.cands.length, r.L.comparison);
    return buildReport(ctx, r.L, r.cands, r.rejected, r.origInv, r.meta, r.ranking, summary);
  });
  // history shows the product name instead of "Cek penawaran (screenshot)"
  const title = (report.simple as { product?: { name?: string } } | undefined)?.product?.name ?? null;
  return { report, expectedSections: 16, title };
}
