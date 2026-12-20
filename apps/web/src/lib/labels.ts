import { bi, tr } from "./i18n";

/** Labels shown in the UI (ports of the constants at the top of the old app.js). */
export const KIND: Record<string, string> = bi(
  { fact: "fakta bersumber", estimate: "estimasi", assumption: "asumsi", unknown: "belum diketahui", user_provided: "dari pengguna" } as Record<string, string>,
  { fact: "sourced fact", estimate: "estimate", assumption: "assumption", unknown: "unknown", user_provided: "from the user" },
);
export const STATUS: Record<string, [string, string]> = bi(
  {
    draft: ["Draf", ""],
    planning: ["Menyiapkan", "info"],
    running: ["Berjalan", "info"],
    waiting_for_input: ["Menunggu input", "warn"],
    waiting_for_approval: ["Menunggu persetujuan", "warn"],
    validating: ["Memeriksa", "info"],
    completed: ["Selesai", "ok"],
    failed: ["Gagal", "bad"],
    cancelled: ["Dibatalkan", ""],
  } as Record<string, [string, string]>,
  {
    draft: ["Draft", ""],
    planning: ["Preparing", "info"],
    running: ["Running", "info"],
    waiting_for_input: ["Needs input", "warn"],
    waiting_for_approval: ["Needs approval", "warn"],
    validating: ["Checking", "info"],
    completed: ["Done", "ok"],
    failed: ["Failed", "bad"],
    cancelled: ["Cancelled", ""],
  },
);
export const RISK: Record<string, string> = { lower_risk: "ok", caution: "warn", high_risk: "bad", insufficient_information: "" };
export const SEV: Record<string, string> = bi({ high: "tinggi", medium: "sedang", low: "rendah" } as Record<string, string>, { high: "high", medium: "medium", low: "low" });
export const MATCH: Record<string, string> = bi(
  { identical: "Identik", equivalent: "Setara", possible: "Mungkin cocok", rejected: "Tidak cocok" } as Record<string, string>,
  { identical: "Identical", equivalent: "Equivalent", possible: "Possible match", rejected: "No match" },
);
export const ATTR: Record<string, string> = bi(
  { brand: "merek", model: "model", storage: "varian/kapasitas", ram: "RAM", condition: "kondisi", type: "jenis barang" } as Record<string, string>,
  { brand: "brand", model: "model", storage: "variant/capacity", ram: "RAM", condition: "condition", type: "item type" },
);
const DISCLAIMER_ID =
  "VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan. VENTRA tidak dapat menjamin bahwa penjual atau transaksi tertentu aman. Gunakan metode pembayaran yang terlindungi.";
const DISCLAIMER_EN =
  "VENTRA reports what public evidence shows at the time of the check. VENTRA cannot guarantee that any seller or transaction is safe. Use a protected payment method.";
export const disclaimer = () => tr(DISCLAIMER_ID, DISCLAIMER_EN);
export const PLAN_NAME: Record<string, string> = bi(
  { free: "FREE", pro: "PRO", team: "TIM", tamu: "TAMU" } as Record<string, string>,
  { free: "FREE", pro: "PRO", team: "TEAM", tamu: "GUEST" },
);

/** Set after sign-up when the verification email could not be sent; read by the "check your email" page. */
export const flags = { mailFailed: false };
