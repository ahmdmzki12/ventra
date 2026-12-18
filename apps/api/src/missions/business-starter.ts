/**
 * "Mulai usaha" mission: web research on a business idea -> sourced opportunities, competitors and products -> finance
 * scenarios computed by code (never by the model) -> supplier checks -> a 12-section report.
 *
 * Prices and costs enter the calculation only when the exact figure is found in the cited page; otherwise the user is
 * asked for their own estimate, which is then labelled as an assumption.
 */
import { calc, Decimal, parseMoney, priceWindow } from "@ventra/core";
import { untrusted, type Ctx, type Evidence } from "../pipeline/ctx.js";
import { BudgetExceeded, FetchError, NeedInput, type InputField } from "../pipeline/errors.js";
import type { PipelineResult } from "../pipeline/runner.js";
import { BS_DISCLAIMER, hasBanned } from "../pipeline/validator.js";
import { byEvidenceNumber, fmt, LABEL, rp } from "./smart/common.js";
import { investigate, type Investigation } from "./smart/seller.js";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const ASK: InputField[] = [
  { name: "selling_price", label: "Perkiraan harga jual per unit (Rp)" },
  { name: "unit_cost", label: "Perkiraan harga modal per unit (Rp)" },
  { name: "fixed_costs", label: "Biaya tetap per periode (Rp, opsional)" },
];

interface ProductOption {
  name: string;
  selling_price: Decimal | null;
  price_evidence: string | null;
  unit_cost: Decimal | null;
  cost_evidence: string | null;
}

export interface Scenario {
  name: string;
  selling_price: string | null;
  units_sold: number;
  revenue: string | null;
  gross_margin_pct: string | null;
  operating_profit: string | null;
  break_even_units: number | null;
  break_even_note: string | null;
}

interface Supplier {
  name: string;
  inv: Investigation;
  src: string[];
}

const list = (v: unknown): J[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);

/** The first cited page that literally contains the figure, with the text around it. */
function verified(ctx: Ctx, value: Decimal, evIds: unknown): [string, string] | [null, null] {
  for (const i of Array.isArray(evIds) ? evIds : []) {
    if (typeof i === "string" && ctx.evidence.has(i)) {
      const w = priceWindow(value, ctx.fulltext.get(i) ?? "");
      if (w) return [i, w];
    }
  }
  return [null, null];
}

export async function runBusinessStarter(ctx: Ctx): Promise<J> {
  const inp: J = ctx.m.input;
  const capital = parseMoney(inp.capital);
  if (capital === null || capital.lte(0)) {
    throw new NeedInput("Modal awal diperlukan untuk menghitung estimasi.", [{ name: "capital", label: "Modal awal (Rp)" }]);
  }
  const description = String(inp.description ?? "");

  const qs = await ctx.task("plan", "Memahami tujuan dan menyusun rencana riset", async () => {
    const raw = await ctx.llmJson(
      "bs_plan",
      'Task: plan web research for a business idea. Return {"queries":[3 short Indonesian search queries about market demand, trends and competitors],"product_keywords":[up to 2 product keywords]}.',
      untrusted(`Idea: ${description}\nLocation: ${inp.location ?? null}\nPreferences: ${inp.preferences ?? null}\nCapital IDR: ${capital.toString()}`),
    );
    const clean = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => String(x)).filter((x) => x.trim()).map((x) => x.slice(0, n)) : []);
    let queries = clean(raw.queries, 100).slice(0, 3);
    if (!queries.length) queries = [`peluang bisnis ${description.slice(0, 60)}`];
    const kws = clean(raw.product_keywords, 60).slice(0, 2);
    if (kws[0]) queries.push(`supplier grosir ${kws[0]}`, `harga jual ${kws[0]}`);
    return queries;
  });

  const lim: string[] = [];
  const syn: J = await ctx.task("market", "Meriset pasar, kompetitor, dan harga", async () => {
    const evs: Evidence[] = [];
    for (const q of qs) {
      try {
        evs.push(...(await ctx.search(q)));
      } catch (e) {
        if (!(e instanceof BudgetExceeded)) throw e;
        lim.push("Batas pencarian misi tercapai; riset tidak lengkap.");
        break;
      }
    }
    const uniq = [...new Map(evs.map((e) => [e.evidence_id, e])).values()];
    for (const e of uniq.slice(0, 4)) {
      if (!e.source_url) continue;
      try {
        ctx.fulltext.set(e.evidence_id, (await ctx.fetch(e.source_url)).text);
      } catch (err) {
        if (!(err instanceof FetchError || err instanceof BudgetExceeded)) throw err;
      }
    }
    if (!uniq.length) return {};
    return ctx.llmJson(
      "bs_synth",
      'Task: synthesize market research strictly from the evidence items. Return {"opportunities":[{"title","reason","evidence_ids":[id]}],"competitors":[{"name","note","evidence_ids":[id]}],' +
        '"product_options":[{"name","selling_price":number|null,"unit_cost":number|null,"price_evidence_ids":[id],"cost_evidence_ids":[id]}],' +
        '"suppliers":[{"name","evidence_ids":[id]}],"missing_information":[string]}. Prices and costs only if literally written in the cited item. Max 4 items per list. Indonesian text.',
      untrusted(`Business idea: ${description}\nEvidence items:\n${ctx.evidenceBrief(uniq.slice(0, 8))}`),
    );
  });

  const ok = (ids: unknown): string[] => (Array.isArray(ids) ? ids.filter((i): i is string => typeof i === "string" && ctx.evidence.has(i)) : []);
  const opps = list(syn.opportunities).slice(0, 4).filter((o) => ok(o.evidence_ids).length);
  const comps = list(syn.competitors).slice(0, 4).filter((c) => ok(c.evidence_ids).length);
  const sups = list(syn.suppliers).slice(0, 4).filter((s) => ok(s.evidence_ids).length && String(s.name ?? "").trim());

  let chosen: ProductOption | null = null;
  const prods: ProductOption[] = [];
  for (const po of list(syn.product_options).slice(0, 4)) {
    const sp = parseMoney(po.selling_price);
    const uc = parseMoney(po.unit_cost);
    const [spe, spw] = sp ? verified(ctx, sp, po.price_evidence_ids) : [null, null];
    const [uce, ucw] = uc ? verified(ctx, uc, po.cost_evidence_ids) : [null, null];
    const p: ProductOption = { name: String(po.name ?? "").slice(0, 80), selling_price: spe ? sp : null, price_evidence: spe, unit_cost: uce ? uc : null, cost_evidence: uce };
    prods.push(p);
    for (const [eid, w] of [[spe, spw], [uce, ucw]] as const) {
      if (eid && w) {
        const ev = ctx.evidence.get(eid)!;
        Object.assign(ev, { excerpt: w.slice(0, 600), confidence: "medium" });
        await ctx.repo.addEvidence(ctx.mid, eid, ev);
      }
    }
    if (!chosen && spe && uce) chosen = p;
  }

  const a: J = inp.assumptions && typeof inp.assumptions === "object" ? inp.assumptions : {};
  let basis: string | null = chosen ? "sumber" : null;
  if (!chosen) {
    const sp = parseMoney(a.selling_price);
    const uc = parseMoney(a.unit_cost);
    if (sp && uc && sp.gt(0) && uc.gt(0)) {
      chosen = { name: "Produk (asumsi pengguna)", selling_price: sp, unit_cost: uc, price_evidence: null, cost_evidence: null };
      basis = "asumsi pengguna";
    } else {
      throw new NeedInput(
        "Harga jual dan harga modal per unit tidak ditemukan secara eksplisit di sumber. Masukkan perkiraan Anda agar perhitungan bisa dijalankan.",
        ASK,
      );
    }
  }
  const fixedGiven = parseMoney(a.fixed_costs);
  const fixed = fixedGiven ?? new Decimal(0);
  const u = chosen.unit_cost!;
  const p = chosen.selling_price!;

  const { units, scen, invCost } = await ctx.task("finance", "Menghitung modal, margin, dan titik impas", async () => {
    const units = capital.times("0.6").div(u).floor().toNumber();
    const scen: Scenario[] = [];
    if (units >= 1) {
      const variants: [string, string, string][] = [["Konservatif", "0.9", "0.6"], ["Dasar", "1", "0.8"], ["Optimis", "1.05", "1"]];
      for (const [name, pf, share] of variants) {
        const sold = new Decimal(units).times(share).floor().toNumber();
        const price = p.times(pf);
        const s = calc.scenario(price, u, u, fixed, sold);
        scen.push({
          name,
          selling_price: fmt(price),
          units_sold: sold,
          revenue: fmt(s.revenue),
          gross_margin_pct: fmt(s.gross_margin_pct.toDecimalPlaces(2, Decimal.ROUND_HALF_EVEN)),
          operating_profit: fmt(s.estimated_operating_profit),
          // without fixed costs "break-even at 0 units" is true but meaningless: say it was not computed
          break_even_units: fixedGiven ? s.break_even_units : null,
          break_even_note: fixedGiven ? null : "biaya tetap belum diisi",
        });
      }
    }
    return { units, scen, invCost: calc.procurementTotal(u, units) };
  });

  const suppliers: Supplier[] = await ctx.task("suppliers", "Memeriksa pemasok dari bukti publik", async () => {
    const out: Supplier[] = [];
    for (const s of sups.slice(0, 2)) {
      const name = String(s.name).slice(0, 80);
      out.push({ name, inv: await investigate(ctx, name, { nQueries: 2 }), src: ok(s.evidence_ids) });
    }
    return out;
  });

  return ctx.task("report", "Menyusun laporan", () =>
    buildBsReport(ctx, { capital, chosen: chosen!, basis: basis!, fixed, units, invCost, scen, opps, comps, prods, suppliers, syn, lim, ok }),
  );
}

interface BsData {
  capital: Decimal;
  chosen: ProductOption;
  basis: string;
  fixed: Decimal;
  units: number;
  invCost: Decimal;
  scen: Scenario[];
  opps: J[];
  comps: J[];
  prods: ProductOption[];
  suppliers: Supplier[];
  syn: J;
  lim: string[];
  ok: (ids: unknown) => string[];
}

async function buildBsReport(ctx: Ctx, d: BsData): Promise<J> {
  const { capital, chosen, basis, fixed, units, invCost, scen, opps, comps, prods, suppliers, syn, lim, ok } = d;
  const ts = new Date().toISOString();
  const evAll = [...ctx.evidence.keys()].sort(byEvidenceNumber);
  const C = (text: string, kind: string, ev: string[] = []) => ({ text, kind, evidence_ids: [...ev] });
  const fromSource = basis === "sumber";
  const chosenIds = [chosen.price_evidence, chosen.cost_evidence].filter((i): i is string => !!i);

  let summary =
    `Dengan modal ${rp(capital)}, riset menemukan ${opps.length} peluang dan ${comps.length} kompetitor yang bersumber. ` +
    (scen.length
      ? `Perhitungan memakai harga jual ${rp(chosen.selling_price)} dan modal ${rp(chosen.unit_cost)} per unit (${basis}); hasilnya estimasi, bukan jaminan keuntungan.`
      : "Modal belum cukup untuk membeli stok awal.");
  try {
    const r = await ctx.llmJson(
      "summary",
      'Write a 3-4 sentence neutral Indonesian summary using ONLY the facts. No guarantees of profit. Return {"summary": string}.',
      untrusted(JSON.stringify({ capital: fmt(capital), opportunities: opps.map((o) => o.title), scenarios: scen, basis })),
    );
    const t = String(r.summary ?? "").trim();
    if (t.length >= 40 && t.length <= 900 && !hasBanned(t)) summary = t;
  } catch {
    // the factual fallback above stays
  }

  const assump = [
    C(`Harga jual ${rp(chosen.selling_price)} dan modal per unit ${rp(chosen.unit_cost)} (${basis}).`, fromSource ? "fact" : "assumption", fromSource ? chosenIds : []),
    C("Asumsi: 60% modal dialokasikan untuk stok awal; 40% sisanya menjadi cadangan operasional.", "assumption"),
    C(`Asumsi biaya tetap per periode: ${rp(fixed)}${fixed.isZero() ? " (tidak diisi, dianggap nol)" : ""}`, "assumption"),
    C("Asumsi penjualan: konservatif 60%, dasar 80%, optimis 100% dari stok awal; harga jual 90%, 100%, 105% dari harga dasar.", "assumption"),
  ];
  const missing = (Array.isArray(syn.missing_information) ? syn.missing_information : []).slice(0, 6).map(String);
  const unkTexts = [...missing, ...lim];
  const unk = unkTexts.length ? unkTexts.map((x) => C(x, "unknown")) : [C("Tidak ada batasan tambahan yang tercatat.", "unknown")];
  const capitalText = `Modal ${rp(capital)}: stok awal ${units} unit senilai ${rp(invCost)}; sisanya cadangan.`;
  const breakEven = (s: Scenario) =>
    s.break_even_units !== null ? `${s.break_even_units} unit` : s.break_even_note ? `belum dihitung karena ${s.break_even_note}` : "tidak tercapai";
  const or = <T>(xs: T[], fallback: T) => (xs.length ? xs : [fallback]);

  const secs: [number, string, ReturnType<typeof C>[]][] = [
    [1, "Ringkasan Eksekutif", [C(summary, evAll.length ? "estimate" : "unknown", evAll.slice(0, 6))]],
    [2, "Peluang Bisnis", or(opps.map((o) => C(`${o.title}: ${o.reason ?? ""}`.slice(0, 300), "fact", ok(o.evidence_ids))), C("Belum ada peluang yang didukung sumber.", "unknown"))],
    [3, "Riset Pasar", [evAll.length ? C(`${evAll.length} sumber dikumpulkan dan dibaca untuk riset ini.`, "fact", evAll.slice(0, 1)) : C("Tidak ada sumber yang terkumpul.", "unknown")]],
    [4, "Analisis Kompetitor", or(comps.map((c) => C(`${c.name ?? ""}: ${c.note ?? ""}`.slice(0, 300), "fact", ok(c.evidence_ids))), C("Kompetitor belum teridentifikasi dari sumber.", "unknown"))],
    [
      5,
      "Rekomendasi Produk",
      or(
        prods.map((p) => {
          const ids = [p.price_evidence, p.cost_evidence].filter((i): i is string => !!i);
          return C(
            `${p.name}: harga jual ${p.selling_price ? rp(p.selling_price) : "belum diketahui"}, modal ${p.unit_cost ? rp(p.unit_cost) : "belum diketahui"}`,
            ids.length ? "fact" : "unknown",
            ids,
          );
        }),
        C("Belum ada opsi produk dengan harga bersumber.", "unknown"),
      ),
    ],
    [
      6,
      "Investigasi Pemasok",
      or(
        suppliers.map((s) => C(`${s.name}: ${LABEL[s.inv.status]}. ${s.inv.reasons.join("; ")}`, s.inv.evidence_ids.length ? "fact" : "unknown", s.inv.evidence_ids)),
        C("Belum ada pemasok bersumber untuk diperiksa.", "unknown"),
      ),
    ],
    [7, "Estimasi Modal Awal", [fromSource ? C(capitalText, "estimate", chosenIds) : C(capitalText, "assumption")]],
    [
      8,
      "Skenario Keuangan",
      or(
        scen.map((s) =>
          C(
            `${s.name}: pendapatan ${rp(s.revenue)}, margin kotor ${s.gross_margin_pct}%, estimasi laba operasi ${s.operating_profit} IDR, titik impas ${breakEven(s)}.`,
            "assumption",
          ),
        ),
        C("Modal belum cukup untuk membeli satu unit stok awal.", "unknown"),
      ),
    ],
    [9, "Penilaian Risiko", [C("Risiko utama: permintaan, harga pemasok, dan biaya yang belum masuk perhitungan (pajak, platform, retur).", "assumption")]],
    [10, "Langkah Berikutnya", [C("Verifikasi harga pemasok langsung, uji pasar skala kecil, lalu perbarui asumsi sebelum membeli stok besar.", "assumption")]],
    [11, "Asumsi dan Batasan", [...assump, ...unk]],
    [12, "Sumber dan Waktu Pengecekan", [C(`Terakhir dicek: ${ts}`, evAll.length ? "fact" : "unknown", evAll.slice(0, 1))]],
  ];
  return {
    type: "business_starter",
    generated_at: ts,
    summary,
    disclaimer: BS_DISCLAIMER,
    scenarios: scen,
    assumptions: assump.map((x) => x.text),
    sections: secs.map(([n, title, claims]) => ({ n, title, claims })),
    evidence: evAll.map((i) => ctx.evidence.get(i)),
  };
}

export async function businessStarterPipeline(ctx: Ctx): Promise<PipelineResult> {
  const report = await runBusinessStarter(ctx);
  return { report, expectedSections: 12 };
}
