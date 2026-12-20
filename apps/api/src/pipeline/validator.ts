import { Decimal } from "@ventra/core";
import { tx } from "../lib/i18n.js";

/** Report Validator. Deterministic checks; a report that fails is never shown as completed. */

const BANNED = [
  /100\s*%\s*(safe|aman|legit|terpercaya|asli)/i,
  /\b(is|are|was)\s+guaranteed\b/i,
  /\b(dijamin|terjamin)\s+(aman|asli|legit)/i,
  /verified\s+seller/i,
  /penjual\s+terverifikasi/i,
  /scam-?free/i,
  /bebas\s+penipuan/i,
  /pasti\s+(penipu|aman)/i,
  /\b(adalah|merupakan)\s+(seorang\s+)?(penipu|scammer)\b/i,
  /\bis\s+a\s+scam(mer)?\b/i,
  /terbukti\s+(menipu|penipu)/i,
  /terjamin\s+kualitas/i,
  /kualitas(nya)?\s+terjamin/i,
  /pasti\s+asli/i,
  /\bdijamin\b/i,
  /\bguaranteed\s+(safe|genuine|authentic|legit|original)/i,
  /\b(definitely|certainly)\s+(a\s+)?(scam|scammer|fraud|safe|genuine)/i,
  /\bproven\s+(fraud|scam|scammer)/i,
  /\bquality\s+(is\s+)?guaranteed\b/i,
];

export const BS_DISCLAIMER =
  "Hasil ini adalah estimasi berdasarkan sumber publik dan asumsi yang tercantum. Bukan nasihat keuangan atau hukum; " +
  "verifikasi secara mandiri sebelum mengambil keputusan.";
export const DISCLAIMER =
  "VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan. VENTRA tidak dapat menjamin bahwa " +
  "penjual atau transaksi tertentu aman. Gunakan metode pembayaran yang terlindungi.";
export const BS_DISCLAIMER_EN =
  "These results are estimates based on public sources and the stated assumptions. Not financial or legal advice; " +
  "verify independently before making a decision.";
export const DISCLAIMER_EN =
  "VENTRA reports what public evidence shows at the time of the check. VENTRA cannot guarantee that " +
  "any seller or transaction is safe. Use a protected payment method.";
export const disclaimer = () => tx(DISCLAIMER, DISCLAIMER_EN);
export const bsDisclaimer = () => tx(BS_DISCLAIMER, BS_DISCLAIMER_EN);
const DISCLAIMERS = new Set([DISCLAIMER, BS_DISCLAIMER, DISCLAIMER_EN, BS_DISCLAIMER_EN]);
const KINDS = new Set(["fact", "estimate", "assumption", "unknown", "user_provided"]);
const RISK = new Set(["lower_risk", "caution", "high_risk", "insufficient_information"]);

export const hasBanned = (text: unknown) => BANNED.some((p) => p.test(String(text ?? "")));

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const arr = (x: unknown): J[] => (Array.isArray(x) ? x : []);

function* texts(report: J): Generator<string> {
  yield report.summary ?? "";
  for (const s of arr(report.sections)) for (const c of arr(s.claims)) yield c.text ?? "";
  const simple = report.simple ?? {};
  for (const k of ["headline", "meaning"]) yield simple[k] ?? "";
  for (const k of ["good", "watch", "tips"]) for (const t of arr(simple[k])) yield String(t);
  const comp = report.comparison ?? {};
  for (const grp of ["cheaper", "premium"]) {
    for (const r of arr(comp[grp])) {
      yield r.reason ?? "";
      for (const t of arr(r.advantages)) yield String(t);
      for (const t of arr(r.drawbacks)) yield String(t);
    }
  }
  for (const t of arr(comp.notes)) yield String(t);
}

function dec(x: unknown): Decimal | null {
  if (x === null || x === undefined || x === "") return null;
  try {
    return new Decimal(String(x));
  } catch {
    return null;
  }
}

export interface Validation {
  ok: boolean;
  issues: string[];
  [k: string]: unknown;
}

export function validateReport(report: J, knownEvidenceIds: Set<string>, expectedSections: number): Validation {
  const issues: string[] = [];
  for (const t of texts(report)) if (hasBanned(t)) issues.push(`language not allowed: '${t.slice(0, 60)}'`);
  const secs = arr(report.sections);
  if (secs.length !== expectedSections) issues.push(`expected ${expectedSections} sections, found ${secs.length}`);
  for (const s of secs) {
    for (const c of arr(s.claims)) {
      const k = c.kind;
      if (!KINDS.has(k)) {
        issues.push(`section ${s.n}: invalid claim kind`);
        continue;
      }
      const ev = arr(c.evidence_ids) as unknown as string[];
      if ((k === "fact" || k === "estimate") && !ev.length) issues.push(`section ${s.n}: ${k} claim without evidence`);
      for (const e of ev) if (!knownEvidenceIds.has(e)) issues.push(`section ${s.n}: unknown evidence id ${e}`);
    }
  }
  if (!DISCLAIMERS.has(report.disclaimer)) issues.push("standing disclaimer missing");
  if (report.type === "smart_purchase") {
    const risk = report.risk ?? {};
    if (!RISK.has(risk.status)) issues.push("invalid risk status");
    for (const o of arr(report.offers)) {
      if (o.match_class === "identical" && (arr(o.differing).length || arr(o.unknown).length)) {
        issues.push(`offer ${o.offer_id} labeled identical but has differing/unknown attributes`);
      }
      const p = dec(o.price);
      const tot = dec(o.total_cost);
      if (p !== null && tot !== null) {
        const exp = p.plus(dec(o.shipping) ?? 0);
        if (!tot.eq(exp)) issues.push(`offer ${o.offer_id} total cost does not reconcile`);
      }
    }
    if (risk.status === "lower_risk" && !arr(risk.evidence_ids).length) issues.push("lower_risk without cited evidence");
  }
  return { ok: !issues.length, issues: issues.slice(0, 20) };
}
