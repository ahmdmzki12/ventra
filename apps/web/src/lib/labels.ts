/** Labels shown in the UI (ports of the constants at the top of the old app.js). */
export const KIND: Record<string, string> = {
  fact: "fakta bersumber",
  estimate: "estimasi",
  assumption: "asumsi",
  unknown: "belum diketahui",
  user_provided: "dari pengguna",
};
export const STATUS: Record<string, [string, string]> = {
  draft: ["Draf", ""],
  planning: ["Menyiapkan", "info"],
  running: ["Berjalan", "info"],
  waiting_for_input: ["Menunggu input", "warn"],
  waiting_for_approval: ["Menunggu persetujuan", "warn"],
  validating: ["Memeriksa", "info"],
  completed: ["Selesai", "ok"],
  failed: ["Gagal", "bad"],
  cancelled: ["Dibatalkan", ""],
};
export const RISK: Record<string, string> = { lower_risk: "ok", caution: "warn", high_risk: "bad", insufficient_information: "" };
export const SEV: Record<string, string> = { high: "tinggi", medium: "sedang", low: "rendah" };
export const MATCH: Record<string, string> = { identical: "Identik", equivalent: "Setara", possible: "Mungkin cocok", rejected: "Tidak cocok" };
export const ATTR: Record<string, string> = { brand: "merek", model: "model", storage: "varian/kapasitas", ram: "RAM", condition: "kondisi", type: "jenis barang" };
export const DISCLAIMER =
  "VENTRA melaporkan apa yang ditunjukkan bukti publik pada saat pengecekan. VENTRA tidak dapat menjamin bahwa penjual atau transaksi tertentu aman. Gunakan metode pembayaran yang terlindungi.";
export const PLAN_NAME: Record<string, string> = { free: "FREE", pro: "PRO", team: "TIM", tamu: "TAMU" };

/** Set after sign-up when the verification email could not be sent; read by the "check your email" page. */
export const flags = { mailFailed: false };
