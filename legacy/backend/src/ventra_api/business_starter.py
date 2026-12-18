import json
import math
from datetime import datetime, timezone
from decimal import Decimal

from ventra_core import calc

from .pipeline_core import BudgetExceeded, Ctx, NeedInput, domain, parse_money, price_window, untrusted
from .providers import FetchError
from .smart_purchase import LABEL, fmt, investigate, rp
from .validator import BS_DISCLAIMER, has_banned

ASK = [{"name": "selling_price", "label": "Perkiraan harga jual per unit (Rp)"}, {"name": "unit_cost", "label": "Perkiraan harga modal per unit (Rp)"},
       {"name": "fixed_costs", "label": "Biaya tetap per periode (Rp, opsional)"}]


def verified(ctx, value, ev_ids):
    for i in ev_ids or []:
        if i in ctx.evidence:
            w = price_window(value, ctx.fulltext.get(i, ""))
            if w:
                return i, w
    return None, None


def run_business_starter(ctx: Ctx):
    inp = ctx.m["input"]
    capital = parse_money(inp.get("capital"))
    if capital is None or capital <= 0:
        raise NeedInput("Modal awal diperlukan untuk menghitung estimasi.", [{"name": "capital", "label": "Modal awal (Rp)"}])
    with ctx.task("plan", "Memahami tujuan dan menyusun rencana riset"):
        raw = ctx.llm_json("bs_plan", 'Task: plan web research for a business idea. Return {"queries":[3 short Indonesian search queries about market demand, trends and competitors],"product_keywords":[up to 2 product keywords]}.',
                           untrusted(f"Idea: {inp['description']}\nLocation: {inp.get('location')}\nPreferences: {inp.get('preferences')}\nCapital IDR: {capital}"))
        qs = [str(q)[:100] for q in (raw.get("queries") or []) if str(q).strip()][:3] or [f"peluang bisnis {inp['description'][:60]}"]
        kws = [str(k)[:60] for k in (raw.get("product_keywords") or []) if str(k).strip()][:2]
        qs += [f"supplier grosir {k}" for k in kws[:1]] + [f"harga jual {k}" for k in kws[:1]]
    evs, lim = [], []
    with ctx.task("market", "Meriset pasar, kompetitor, dan harga"):
        for q in qs:
            try:
                evs += ctx.search(q)
            except BudgetExceeded:
                lim.append("Batas pencarian misi tercapai; riset tidak lengkap.")
                break
        uniq = list({e["evidence_id"]: e for e in evs}.values())
        for e in uniq[:4]:
            try:
                ctx.fulltext[e["evidence_id"]] = ctx.fetch(e["source_url"]).text
            except (FetchError, BudgetExceeded):
                pass
        syn = {}
        if uniq:
            syn = ctx.llm_json("bs_synth",
                               'Task: synthesize market research strictly from the evidence items. Return {"opportunities":[{"title","reason","evidence_ids":[id]}],"competitors":[{"name","note","evidence_ids":[id]}],'
                               '"product_options":[{"name","selling_price":number|null,"unit_cost":number|null,"price_evidence_ids":[id],"cost_evidence_ids":[id]}],'
                               '"suppliers":[{"name","evidence_ids":[id]}],"missing_information":[string]}. Prices and costs only if literally written in the cited item. Max 4 items per list. Indonesian text.',
                               untrusted(f"Business idea: {inp['description']}\nEvidence items:\n{ctx.evidence_brief(uniq[:8])}"))
    ok = lambda ids: [i for i in (ids or []) if i in ctx.evidence]
    opps = [o for o in (syn.get("opportunities") or [])[:4] if ok(o.get("evidence_ids"))]
    comps = [c for c in (syn.get("competitors") or [])[:4] if ok(c.get("evidence_ids"))]
    sups = [s for s in (syn.get("suppliers") or [])[:4] if ok(s.get("evidence_ids")) and str(s.get("name") or "").strip()]
    chosen = None
    prods = []
    for po in (syn.get("product_options") or [])[:4]:
        sp, uc = parse_money(po.get("selling_price")), parse_money(po.get("unit_cost"))
        spe, spw = verified(ctx, sp, po.get("price_evidence_ids")) if sp else (None, None)
        uce, ucw = verified(ctx, uc, po.get("cost_evidence_ids")) if uc else (None, None)
        prods.append({"name": str(po.get("name") or "")[:80], "selling_price": sp if spe else None, "price_evidence": spe, "unit_cost": uc if uce else None, "cost_evidence": uce})
        for eid, w in ((spe, spw), (uce, ucw)):
            if eid and w:
                ev = ctx.evidence[eid]
                ev.update(excerpt=w[:600], confidence="medium")
                ctx.repo.add_evidence(ctx.mid, eid, ev)
        if not chosen and spe and uce:
            chosen = prods[-1]
    a = inp.get("assumptions") or {}
    basis = "sumber" if chosen else None
    if not chosen:
        sp, uc = parse_money(a.get("selling_price")), parse_money(a.get("unit_cost"))
        if sp and uc and sp > 0 and uc > 0:
            chosen, basis = {"name": "Produk (asumsi pengguna)", "selling_price": sp, "unit_cost": uc, "price_evidence": None, "cost_evidence": None}, "asumsi pengguna"
        else:
            raise NeedInput("Harga jual dan harga modal per unit tidak ditemukan secara eksplisit di sumber. Masukkan perkiraan Anda agar perhitungan bisa dijalankan.", ASK)
    fixed_given = parse_money(a.get("fixed_costs"))
    fixed = fixed_given or Decimal(0)
    with ctx.task("finance", "Menghitung modal, margin, dan titik impas"):
        u, p = chosen["unit_cost"], chosen["selling_price"]
        units = int((capital * Decimal("0.6") / u).to_integral_value(rounding="ROUND_FLOOR"))
        scen = []
        if units >= 1:
            for name, pf, share in (("Konservatif", Decimal("0.9"), Decimal("0.6")), ("Dasar", Decimal(1), Decimal("0.8")), ("Optimis", Decimal("1.05"), Decimal(1))):
                sold = int((units * share).to_integral_value(rounding="ROUND_FLOOR"))
                s = calc.scenario(p * pf, u, u, fixed, sold)
                scen.append({"name": name, "selling_price": fmt(p * pf), "units_sold": sold, "revenue": fmt(s["revenue"]), "gross_margin_pct": fmt(round(s["gross_margin_pct"], 2)),
                             "operating_profit": fmt(s["estimated_operating_profit"]),
                             # without fixed costs "break-even at 0 units" is true but meaningless: say it was not computed
                             "break_even_units": s["break_even_units"] if fixed_given else None,
                             "break_even_note": None if fixed_given else "biaya tetap belum diisi"})
        inv_cost = calc.procurement_total(u, units)
    suppliers = []
    with ctx.task("suppliers", "Memeriksa pemasok dari bukti publik"):
        for s in sups[:2]:
            iv = investigate(ctx, str(s["name"])[:80], n_queries=2)
            suppliers.append({"name": str(s["name"])[:80], "inv": iv, "src": ok(s.get("evidence_ids"))})
    with ctx.task("report", "Menyusun laporan"):
        return build_bs_report(ctx, inp, capital, chosen, basis, fixed, units, inv_cost, scen, opps, comps, prods, suppliers, syn, lim, ok)


def build_bs_report(ctx, inp, capital, chosen, basis, fixed, units, inv_cost, scen, opps, comps, prods, suppliers, syn, lim, ok):
    ts = datetime.now(timezone.utc).isoformat()
    ev_all = sorted(ctx.evidence, key=lambda x: int(x[1:]))
    C = lambda t, k, ev=(): {"text": t, "kind": k, "evidence_ids": list(ev)}
    fallback = (f"Dengan modal {rp(capital)}, riset menemukan {len(opps)} peluang dan {len(comps)} kompetitor yang bersumber. "
                + (f"Perhitungan memakai harga jual {rp(chosen['selling_price'])} dan modal {rp(chosen['unit_cost'])} per unit ({basis}); hasilnya estimasi, bukan jaminan keuntungan." if scen else "Modal belum cukup untuk membeli stok awal."))
    summary = fallback
    try:
        r = ctx.llm_json("summary", 'Write a 3-4 sentence neutral Indonesian summary using ONLY the facts. No guarantees of profit. Return {"summary": string}.',
                         untrusted(json.dumps({"capital": fmt(capital), "opportunities": [o["title"] for o in opps], "scenarios": scen, "basis": basis}, ensure_ascii=False)))
        t = str(r.get("summary") or "").strip()
        if 40 <= len(t) <= 900 and not has_banned(t):
            summary = t
    except Exception:
        pass
    assump = [C(f"Harga jual {rp(chosen['selling_price'])} dan modal per unit {rp(chosen['unit_cost'])} ({basis}).", "fact" if basis == "sumber" else "assumption",
                [i for i in (chosen.get("price_evidence"), chosen.get("cost_evidence")) if i] if basis == "sumber" else []),
              C("Asumsi: 60% modal dialokasikan untuk stok awal; 40% sisanya menjadi cadangan operasional.", "assumption"),
              C(f"Asumsi biaya tetap per periode: {rp(fixed)}" + (" (tidak diisi, dianggap nol)" if fixed == 0 else ""), "assumption"),
              C("Asumsi penjualan: konservatif 60%, dasar 80%, optimis 100% dari stok awal; harga jual 90%, 100%, 105% dari harga dasar.", "assumption")]
    unk = [C(x, "unknown") for x in list(syn.get("missing_information") or [])[:6] + lim] or [C("Tidak ada batasan tambahan yang tercatat.", "unknown")]
    secs = [
        (1, "Ringkasan Eksekutif", [C(summary, "estimate" if ev_all else "unknown", ev_all[:6])]),
        (2, "Peluang Bisnis", [C(f"{o['title']}: {o.get('reason', '')}"[:300], "fact", ok(o["evidence_ids"])) for o in opps] or [C("Belum ada peluang yang didukung sumber.", "unknown")]),
        (3, "Riset Pasar", [C(f"{len(ev_all)} sumber dikumpulkan dan dibaca untuk riset ini.", "fact", ev_all[:1])] if ev_all else [C("Tidak ada sumber yang terkumpul.", "unknown")]),
        (4, "Analisis Kompetitor", [C(f"{c.get('name', '')}: {c.get('note', '')}"[:300], "fact", ok(c["evidence_ids"])) for c in comps] or [C("Kompetitor belum teridentifikasi dari sumber.", "unknown")]),
        (5, "Rekomendasi Produk", [C(f"{p['name']}: harga jual {rp(p['selling_price']) if p['selling_price'] else 'belum diketahui'}, modal {rp(p['unit_cost']) if p['unit_cost'] else 'belum diketahui'}",
                                     "fact" if (p["price_evidence"] or p["cost_evidence"]) else "unknown", [i for i in (p["price_evidence"], p["cost_evidence"]) if i]) for p in prods] or [C("Belum ada opsi produk dengan harga bersumber.", "unknown")]),
        (6, "Investigasi Pemasok", [C(f"{s['name']}: {LABEL[s['inv']['status']]}. {'; '.join(s['inv']['reasons'])}", "fact" if s["inv"]["evidence_ids"] else "unknown", s["inv"]["evidence_ids"] or []) for s in suppliers] or [C("Belum ada pemasok bersumber untuk diperiksa.", "unknown")]),
        (7, "Estimasi Modal Awal", [C(f"Modal {rp(capital)}: stok awal {units} unit senilai {rp(inv_cost)}; sisanya cadangan.", "estimate", [i for i in (chosen.get('price_evidence'), chosen.get('cost_evidence')) if i]) if basis == "sumber" else C(f"Modal {rp(capital)}: stok awal {units} unit senilai {rp(inv_cost)}; sisanya cadangan.", "assumption")]),
        (8, "Skenario Keuangan", [C(f"{s['name']}: pendapatan {rp(s['revenue'])}, margin kotor {s['gross_margin_pct']}%, estimasi laba operasi {s['operating_profit']} IDR, titik impas {(str(s['break_even_units']) + ' unit') if s['break_even_units'] is not None else ('belum dihitung karena ' + s['break_even_note']) if s.get('break_even_note') else 'tidak tercapai'}.", "assumption") for s in scen] or [C("Modal belum cukup untuk membeli satu unit stok awal.", "unknown")]),
        (9, "Penilaian Risiko", [C("Risiko utama: permintaan, harga pemasok, dan biaya yang belum masuk perhitungan (pajak, platform, retur).", "assumption")]),
        (10, "Langkah Berikutnya", [C("Verifikasi harga pemasok langsung, uji pasar skala kecil, lalu perbarui asumsi sebelum membeli stok besar.", "assumption")]),
        (11, "Asumsi dan Batasan", assump + unk),
        (12, "Sumber dan Waktu Pengecekan", [C(f"Terakhir dicek: {ts}", "fact" if ev_all else "unknown", ev_all[:1])]),
    ]
    return {"type": "business_starter", "generated_at": ts, "summary": summary, "disclaimer": BS_DISCLAIMER, "scenarios": scen,
            "assumptions": [a["text"] for a in assump], "sections": [{"n": n, "title": t, "claims": c} for n, t, c in secs],
            "evidence": [ctx.evidence[i] for i in ev_all]}
