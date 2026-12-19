import { checkUrlSyntax } from "../lib/safe-url.js";

/**
 * Human-in-the-loop: after a "Beli dengan cerdas" report the agent PROPOSES follow-up actions; nothing happens until
 * the user approves one. Proposals and decisions are mission events (append-only), and every decision is audited.
 *
 * - email_summary: Ventra sends a short summary to the user's own email address (server-side, after approval).
 * - seller_message: a drafted question for the seller. Ventra never sends it; after approval the page copies it and
 *   opens the listing so the user sends it themselves.
 * - open_cheaper: opens the cheaper comparable offer found in the report (Ventra never buys).
 */
export const ACTION_KINDS = ["email_summary", "seller_message", "open_cheaper"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export interface Action {
  id: string;
  kind: ActionKind;
  title: string;
  detail: string;
  why: string;
  preview?: string;
  url?: string | null;
}

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Links are only opened in the user's own browser: an http(s) URL without credentials is enough (no DNS lookup). */
function safe(url: unknown): string | null {
  if (!url || typeof url !== "string") return null;
  try {
    return checkUrlSyntax(url);
  } catch {
    return null;
  }
}

export function rp(v: unknown): string | null {
  const head = String(v ?? "").trim().split(".")[0]!;
  if (!/^-?\d+$/.test(head)) return null;
  return `Rp ${String(BigInt(head)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

export function sellerMessage(report: J): string {
  const s = report.simple ?? {};
  const p = s.product ?? {};
  const name = p.name || "produk ini";
  const price = rp(p.price);
  const qs = [
    `Apakah harga ${price ? `${price} ` : ""}sudah harga final, dan berapa ongkos kirimnya ke kota saya?`,
    "Apakah barangnya baru, asli, dan bergaransi resmi? Boleh minta foto/nomor seri dan bukti garansinya?",
    `Apakah pembayaran bisa lewat checkout ${p.platform || "marketplace"} (bukan transfer langsung)?`,
  ];
  const watch: unknown[] = Array.isArray(s.watch) ? s.watch : [];
  if (watch.some((w) => /ulasan|rating/i.test(String(w)))) qs.push("Boleh minta tautan ulasan pembeli sebelumnya untuk produk ini?");
  return (
    `Halo, saya tertarik dengan ${name}${price ? ` seharga ${price}` : ""}. Sebelum membayar, saya ingin memastikan beberapa hal:\n` +
    qs.map((q, i) => `${i + 1}. ${q}`).join("\n") +
    "\nTerima kasih."
  );
}

/** Proposals for a finished report. user: the owner's account (guests have no email). */
export function propose(report: J, input: J, user: { isGuest: boolean; email: string | null } | null | undefined): Action[] {
  const comp = report.comparison ?? {};
  const out: Action[] = [];
  if (user && !user.isGuest && user.email) {
    out.push({
      id: "a1",
      kind: "email_summary",
      title: "Kirim ringkasan laporan ke email Anda",
      detail: "Ventra akan mengirim ringkasan singkat dan tautan laporan lengkap ke alamat email akun Anda.",
      why: "Agar hasil pemeriksaan mudah dibuka lagi saat Anda akan membayar.",
    });
  }
  const url = safe(input.url);
  out.push({
    id: "a2",
    kind: "seller_message",
    title: "Tanyakan dulu ke penjual sebelum membayar",
    detail:
      "Draf pertanyaan di bawah ini disiapkan agen. Ventra tidak mengirimnya: setelah Anda setuju, pesan disalin dan " +
      (url ? "halaman iklan dibuka" : "Anda kirim sendiri") +
      " agar Anda yang mengirimkannya ke penjual.",
    why: "Beberapa hal belum bisa dipastikan dari sumber publik (harga final, keaslian, cara bayar).",
    preview: sellerMessage(report),
    url,
  });
  const cheaper: J[] = Array.isArray(comp.cheaper) ? comp.cheaper : [];
  const ch = cheaper.find((c) => safe(c.url));
  if (ch) {
    out.push({
      id: "a3",
      kind: "open_cheaper",
      title: `Lihat penawaran lebih murah di ${ch.merchant}`,
      detail:
        `Total sekitar ${rp(ch.total_cost) ?? "tidak diketahui"} (hemat ${rp(ch.diff_rp) ?? "-"}). ` +
        "Ventra hanya membuka halamannya; periksa lagi harga dan penjualnya sebelum membeli.",
      why: "Ditemukan toko dengan produk yang sama dan penjual yang sebanding dengan harga lebih rendah.",
      url: safe(ch.url),
    });
  }
  return out;
}

export interface ActionState extends Action {
  status: "proposed" | "approved" | "rejected" | "failed";
  result: unknown;
  decided_at: string | null;
}

/** Current proposals with their status, rebuilt from the mission's events. */
export function actionState(events: { type: string; payload: J }[]): ActionState[] {
  let props: Action[] = [];
  const dec = new Map<string, J>();
  for (const e of events) {
    if (e.type === "actions_proposed") props = Array.isArray(e.payload.actions) ? e.payload.actions : [];
    else if (e.type === "action_decided") dec.set(String(e.payload.id), e.payload);
  }
  return props.map((a) => {
    const d = dec.get(a.id);
    return { ...a, status: d ? d.status : "proposed", result: d?.result ?? null, decided_at: d?.at ?? null };
  });
}

export function emailText(report: J, link: string): string {
  const s = report.simple ?? {};
  const p = s.product ?? {};
  const lines = [
    `Ringkasan pemeriksaan Ventra untuk: ${p.name || "produk Anda"}`,
    `Harga di iklan: ${rp(p.price) ?? "belum diketahui"} · Penjual: ${p.seller || "tidak terbaca"}`,
    "",
    `Hasil: ${s.label || "-"} — ${s.headline || ""}`,
    "",
    s.meaning || "",
  ];
  const ch = (Array.isArray(report.comparison?.cheaper) ? report.comparison.cheaper : [])[0];
  if (ch) lines.push("", `Pilihan lebih hemat: ${ch.merchant} (total sekitar ${rp(ch.total_cost)}).`);
  const tips: unknown[] = Array.isArray(s.tips) ? s.tips : [];
  if (tips.length) lines.push("", "Sebelum membayar:", ...tips.slice(0, 4).map((t) => `- ${t}`));
  lines.push("", "Laporan lengkap beserta sumbernya:", link, "", "Ventra tidak pernah membeli atau menghubungi penjual atas nama Anda.");
  return lines.join("\n");
}
