"""Human-in-the-loop: after a Beli dengan cerdas report, the agent PROPOSES follow-up actions; nothing happens until the
user approves one. Proposals and decisions are mission events (append-only), so the decision trail is kept without a
new table, and every decision is also written to the audit log.

Actions (all reversible from the user's side, none acts on the user's behalf towards a seller or a shop):
- email_summary: Ventra sends a short summary of the report to the user's own email address (server-side, after approval).
- seller_message: a drafted question for the seller. Ventra never sends it; after approval the page copies it and
  opens the listing so the user sends it themselves.
- open_cheaper: opens the cheaper comparable offer found in the report (after approval; Ventra never buys)."""
from .safe_url import UnsafeUrl, check_url_syntax

KINDS = ("email_summary", "seller_message", "open_cheaper")


def _safe(url):
    """Links are only opened in the user's own browser: an http(s) URL without credentials is enough (no DNS lookup)."""
    try:
        return check_url_syntax(url) if url else None
    except (UnsafeUrl, ValueError, TypeError):
        return None


def _rp(v):
    try:
        return "Rp " + f"{int(str(v).split('.')[0]):,}".replace(",", ".")
    except (TypeError, ValueError):
        return None


def seller_message(report, mission_input):
    s = report.get("simple") or {}
    p = s.get("product") or {}
    name, price = p.get("name") or "produk ini", _rp(p.get("price"))
    qs = ["Apakah harga " + (price + " " if price else "") + "sudah harga final, dan berapa ongkos kirimnya ke kota saya?",
          "Apakah barangnya baru, asli, dan bergaransi resmi? Boleh minta foto/nomor seri dan bukti garansinya?",
          "Apakah pembayaran bisa lewat checkout " + (p.get("platform") or "marketplace") + " (bukan transfer langsung)?"]
    if any("ulasan" in str(w).lower() or "rating" in str(w).lower() for w in s.get("watch") or []):
        qs.append("Boleh minta tautan ulasan pembeli sebelumnya untuk produk ini?")
    return ("Halo, saya tertarik dengan " + name + (" seharga " + price if price else "") + ". Sebelum membayar, saya ingin memastikan beberapa hal:\n"
            + "\n".join(f"{i}. {q}" for i, q in enumerate(qs, 1)) + "\nTerima kasih.")


def propose(report, mission, user):
    """Proposals for a finished report. user: the owner's account row (guests have no email)."""
    s, comp, inp = report.get("simple") or {}, report.get("comparison") or {}, mission.get("input") or {}
    out = []
    if user and not user["is_guest"] and user["email"]:
        out.append({"id": "a1", "kind": "email_summary", "title": "Kirim ringkasan laporan ke email Anda",
                    "detail": "Ventra akan mengirim ringkasan singkat dan tautan laporan lengkap ke alamat email akun Anda.",
                    "why": "Agar hasil pemeriksaan mudah dibuka lagi saat Anda akan membayar."})
    url = _safe(inp.get("url"))
    out.append({"id": "a2", "kind": "seller_message", "title": "Tanyakan dulu ke penjual sebelum membayar",
                "detail": "Draf pertanyaan di bawah ini disiapkan agen. Ventra tidak mengirimnya: setelah Anda setuju, pesan disalin dan "
                          + ("halaman iklan dibuka" if url else "Anda kirim sendiri") + " agar Anda yang mengirimkannya ke penjual.",
                "why": "Beberapa hal belum bisa dipastikan dari sumber publik (harga final, keaslian, cara bayar).",
                "preview": seller_message(report, inp), "url": url})
    ch = next((c for c in comp.get("cheaper") or [] if _safe(c.get("url"))), None)
    if ch:
        out.append({"id": "a3", "kind": "open_cheaper", "title": f"Lihat penawaran lebih murah di {ch['merchant']}",
                    "detail": f"Total sekitar {_rp(ch.get('total_cost')) or 'tidak diketahui'} (hemat {_rp(ch.get('diff_rp')) or '-'}). "
                              "Ventra hanya membuka halamannya; periksa lagi harga dan penjualnya sebelum membeli.",
                    "why": "Ditemukan toko dengan produk yang sama dan penjual yang sebanding dengan harga lebih rendah.",
                    "url": _safe(ch["url"])})
    return out


def state(events):
    """Current proposals with their status: proposed | approved | rejected | failed."""
    props, dec = [], {}
    for e in events:
        if e["type"] == "actions_proposed":
            props = e["payload"].get("actions") or []
        elif e["type"] == "action_decided":
            dec[e["payload"]["id"]] = e["payload"]
    out = []
    for a in props:
        d = dec.get(a["id"])
        out.append({**a, "status": d["status"] if d else "proposed", "result": (d or {}).get("result"), "decided_at": (d or {}).get("at")})
    return out


def email_text(report, link):
    s = report.get("simple") or {}
    p = s.get("product") or {}
    lines = [f"Ringkasan pemeriksaan Ventra untuk: {p.get('name') or 'produk Anda'}",
             f"Harga di iklan: {_rp(p.get('price')) or 'belum diketahui'} · Penjual: {p.get('seller') or 'tidak terbaca'}",
             "", f"Hasil: {s.get('label') or '-'} — {s.get('headline') or ''}", "", s.get("meaning") or ""]
    ch = ((report.get("comparison") or {}).get("cheaper") or [None])[0]
    if ch:
        lines += ["", f"Pilihan lebih hemat: {ch['merchant']} (total sekitar {_rp(ch.get('total_cost'))})."]
    tips = s.get("tips") or []
    if tips:
        lines += ["", "Sebelum membayar:"] + [f"- {t}" for t in tips[:4]]
    lines += ["", "Laporan lengkap beserta sumbernya:", link, "", "Ventra tidak pernah membeli atau menghubungi penjual atas nama Anda."]
    return "\n".join(lines)
