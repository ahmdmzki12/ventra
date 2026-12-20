import { classify, Decimal, indicator, INSUFFICIENT, medianDec, priceVsMarket, reputationScore, type Indicator, type RiskStatus } from "@ventra/core";
import { untrusted, type Ctx, type Evidence } from "../../pipeline/ctx.js";
import { ProviderError } from "../../pipeline/errors.js";
import { hasBanned } from "../../pipeline/validator.js";
import { tx } from "../../lib/i18n.js";
import { classifyLink } from "../link-source.js";
import type { Candidate } from "./alternatives.js";
import { CATALOG, IND_LABEL, domain, reasonId, sortIds } from "./common.js";
import type { Listing } from "./listing.js";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const TRUST_STANDARD =
  "Assessment standard (follow strictly): " +
  "(1) SAME ENTITY: an item counts only if it is clearly about this exact store: same name AND consistent details (platform, city, " +
  "contact, store link). Similar names, other branches or other people with that name are different entities; when unsure, leave it out and set resolved=false. " +
  "(2) INDEPENDENCE: the seller's own ads, store page, social posts and claims ('100% original', 'amanah', 'terpercaya') are the seller's claims, " +
  "not evidence. Several pages copying the same text count as one source. Affiliate lists, SEO 'top 10' pages and generic directories are not evidence of trust. " +
  "(3) independent_scam_reports only when an item explicitly describes a concrete bad experience with THIS store (item not sent, fake item, " +
  "money taken, account blocked) by a buyer or a news/consumer source. A search result title asking 'penipu?' or a forum question without a report does not count. " +
  "A warning published BY the store or brand itself about fraudsters who impersonate it ('waspada penipuan yang mengatasnamakan <store>') " +
  "is not a report against the store, and generic scam-awareness articles are not about this store: never use them as negative indicators. " +
  "(4) established_store_presence only when the store is visible on at least 2 different sites with consistent identity. " +
  "(5) marketplace_buyer_protection_documented / payment_protection_documented=true only when an item shows this offer is paid through a " +
  "platform checkout or escrow (rekber); a seller asking for direct bank transfer is the opposite. " +
  "(6) A high rating, many followers or a badge alone never proves safety, and one complaint alone never proves fraud. " +
  "(7) When evidence is thin or mixed, return fewer indicators, not guesses.";

export interface IndicatorView {
  code: string;
  polarity: string;
  severity: string;
  evidence_ids: string[];
  independent_sources: number;
  label: string;
  explanation: string;
}

/** The result of checking one seller against public evidence. */
export interface Investigation {
  entity: string | null;
  status: RiskStatus;
  reasons: string[];
  rule_trace: string[];
  indicators: IndicatorView[];
  identity_resolved: boolean;
  independent_sources: number;
  payment_protection_documented: boolean | null;
  evidence_ids: string[];
  limitations: string[];
}

export const uncheckedInvestigation = (): Investigation => ({
  entity: null,
  status: INSUFFICIENT,
  payment_protection_documented: null,
  indicators: [],
  evidence_ids: [],
  limitations: [tx("Penjual ini belum diperiksa.", "This seller has not been checked.")],
  reasons: [tx("belum diperiksa", "not checked")],
  rule_trace: [],
  identity_resolved: false,
  independent_sources: 0,
});

export interface InvestigateOptions {
  nQueries: number;
  extra?: Indicator[];
  priceStatus?: "negative" | "ok" | "unknown" | null;
  extraExpl?: Record<string, string>;
  /** evidence ids showing the offer itself goes through a marketplace checkout, used when search says nothing about payment */
  protectionHint?: string[] | null;
  platform?: string | null;
}

/** Public evidence about one seller -> indicators (proposed by the model, each must cite the same entity) -> status (code). */
export async function investigate(ctx: Ctx, name: string | null, o: InvestigateOptions): Promise<Investigation> {
  const out: Investigation = { ...uncheckedInvestigation(), entity: name, reasons: [], limitations: [] };
  const inds: Indicator[] = [...(o.extra ?? [])];
  const expl: Record<string, string> = { ...(o.extraExpl ?? {}) };
  // no name to search: still classify the signals read from the listing itself (they can only lower the status)
  if (!name) out.limitations.push(tx("Nama penjual tidak tersedia, penyelidikan dari sumber publik tidak dapat dilakukan.", "The seller's name is not available, so public sources cannot be checked."));
  let evs: Evidence[] = [];
  if (name) {
    await ctx.checkCancelled();
    const plat = o.platform ? ` ${o.platform}` : "";
    const qs = [`"${name}"${plat} penipu`, `"${name}"${plat} review ulasan`, `"${name}" toko${plat}`].slice(0, o.nQueries);
    const r = await ctx.searchMany(qs.map((q) => [q, { country: "indonesia" }] as [string, J]));
    evs = r.flat;
    if (r.budget) out.limitations.push(tx("Batas pencarian misi tercapai; penyelidikan penjual tidak lengkap.", "The mission's search limit was reached; the seller check is incomplete."));
    if (r.errors.length) out.limitations.push(tx("Layanan pencarian sedang gangguan; penyelidikan penjual tidak lengkap.", "The search service had a problem; the seller check is incomplete."));
  }
  const uniq = new Map(evs.map((e) => [e.evidence_id, e]));
  let raw: J = {};
  if (uniq.size) {
    try {
      raw = await ctx.llmJson(
        "trust",
        "Task: assess public evidence about ONE seller/store. Only use items that clearly concern the SAME entity (same name and consistent details); similar names are different entities. " +
          'Return {"seller_identity":{"resolved":boolean,"same_entity_evidence_ids":[id]},"indicators":[{"code":string,"evidence_ids":[id],"explanation":string}],' +
          '"payment_protection_documented":boolean|null,"payment_protection_evidence_ids":[id]}. ' +
          `Allowed indicator codes: ${Object.keys(CATALOG).join(", ")}. ${TRUST_STANDARD} ` +
          "Explanations: one short neutral sentence in " + tx("Indonesian", "simple English") + " that says what the source shows, without calling anyone a scammer.",
        untrusted(`Seller name: ${name}\nEvidence items:\n${ctx.evidenceBrief([...uniq.values()])}`),
      );
    } catch (e) {
      if (!(e instanceof ProviderError)) throw e;
      out.limitations.push(tx("Layanan AI sedang gangguan saat menilai bukti penjual; penilaian memakai data yang tersedia saja.", "The AI service had a problem assessing the seller evidence; the assessment uses only the data available."));
    }
  }
  const ident: J = raw.seller_identity && typeof raw.seller_identity === "object" ? raw.seller_identity : {};
  const same = (Array.isArray(ident.same_entity_evidence_ids) ? ident.same_entity_evidence_ids : []).map(String).filter((i: string) => uniq.has(i));
  const resolved = !!ident.resolved && same.length > 0;
  for (const it of Array.isArray(raw.indicators) ? raw.indicators : []) {
    const code = String(it?.code ?? "");
    const ev = (Array.isArray(it?.evidence_ids) ? it.evidence_ids : []).map(String).filter((i: string) => same.includes(i)); // must concern the resolved entity
    if (!(code in CATALOG) || !ev.length || !resolved) continue;
    const [pol, sev] = CATALOG[code]!;
    inds.push(indicator(code, pol, sev, ev, new Set(ev.map((i: string) => domain(uniq.get(i)!.source_url))).size));
    const e = String(it.explanation ?? "").slice(0, 240);
    expl[code] = !e || hasBanned(e) ? IND_LABEL[code]! : e;
  }
  let pp: boolean | null = raw.payment_protection_documented ?? null;
  let ppIds = (Array.isArray(raw.payment_protection_evidence_ids) ? raw.payment_protection_evidence_ids : []).map(String).filter((i: string) => uniq.has(i));
  pp = pp === true && ppIds.length ? true : pp === false ? false : null;
  if (pp === null && o.protectionHint && !inds.some((i) => i.code === "off_platform_payment_requested")) {
    pp = true;
    ppIds = [...o.protectionHint];
  }
  const indep = new Set(same.map((i: string) => domain(uniq.get(i)!.source_url))).size;
  const pricePlausible = o.priceStatus === "ok" ? true : o.priceStatus === "negative" ? false : null;
  const res = classify(inds, { identityResolved: resolved, independentSources: indep, paymentProtectionDocumented: pp, pricePlausible });
  const ids = sortIds([...inds.flatMap((i) => i.evidenceIds), ...same, ...ppIds]).filter((i) => ctx.evidence.has(i));
  return {
    ...out,
    status: res.status,
    reasons: res.reasons.map(reasonId),
    rule_trace: res.ruleTrace,
    identity_resolved: resolved,
    independent_sources: indep,
    payment_protection_documented: pp,
    evidence_ids: ids,
    limitations: [...out.limitations, ...(resolved ? [] : [tx("Identitas penjual belum dapat dipastikan dari sumber publik.", "The seller's identity could not be confirmed from public sources.")])],
    indicators: inds.map((i) => ({
      code: i.code,
      polarity: i.polarity,
      severity: i.severity,
      evidence_ids: [...i.evidenceIds],
      independent_sources: i.independentSources,
      label: IND_LABEL[i.code] ?? i.code,
      explanation: expl[i.code] ?? IND_LABEL[i.code] ?? i.code,
    })),
  };
}

/** Median of comparable prices when the listing costs more than factor x that median, else null. */
export function priceAboveMarket(price: Decimal | null, others: Decimal[], factor = "2.5", minComparables = 3): Decimal | null {
  if (price === null || others.length < minComparables) return null;
  const m = medianDec(others);
  return price.gt(m.times(factor)) ? m : null;
}

/** Reputation of the original offer from VERIFIED page numbers only (screenshot/manual values never raise a score). */
export function listingReputation(L: Listing): number | null {
  const v = (d: { value: number | string; status: string } | null) => (d && d.status === "verified" ? d.value : null);
  const st = L.store;
  const ps = L.product_stats;
  const [rating, count] = v(st.rating) !== null ? [st.rating, st.rating_count] : [ps.rating, ps.review_count];
  const s = reputationScore({
    rating: v(rating) as number | null,
    ratingCount: v(count) as number | null,
    sold: (v(ps.sold) ?? v(st.sold)) as number | null,
    label: v(st.label) as string | null,
  });
  return s === null ? null : Math.round(s * 1000) / 1000;
}

export function scores(inv: Investigation, claims: string[]): [number, number, number | null] {
  const cred = { lower_risk: 0.9, caution: 0.5, insufficient_information: 0.25, high_risk: 0 }[inv.status];
  const safe = inv.payment_protection_documented === true ? 0.9 : inv.payment_protection_documented === false ? 0.1 : 0.4;
  const after = !claims.length ? null : claims.length >= 2 ? 0.8 : 0.5;
  return [cred, safe, after];
}

export function comparable(cands: Candidate[]): { comp: Candidate[]; doms: Set<string> } {
  const comp = cands.filter((c) => c.match.matchClass === "identical");
  return { comp, doms: new Set(comp.map((c) => domain(c.url))) };
}

/** Options for investigating one alternative seller (same for the fixed pipeline and the agent's tool). */
export function altJob(c: Candidate, cands: Candidate[]): InvestigateOptions {
  const { comp, doms } = comparable(cands);
  const cps = c.match.matchClass === "identical" && doms.size >= 2 ? priceVsMarket(c.price, comp.map((x) => x.price)) : null;
  return { nQueries: 2, priceStatus: cps, platform: classifyLink(c.url).kind === "marketplace" ? c.platform : null };
}

/** True when the status comes from real negative signs, not only from proof that is still missing. */
export const hasWarningSigns = (inv: Investigation) =>
  inv.rule_trace.some((t) => t.startsWith("rule3: medium/high") || t.startsWith("rule3: >=2 different low") || t.startsWith("rule2"));

export { Decimal };
