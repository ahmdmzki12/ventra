/**
 * English for the server's (Indonesian) error messages on the public pages: sign-in, sign-up, guest and password flows.
 * Keyed by the exact message, so one code with several messages (INVALID_EMAIL, RATE_LIMITED) still reads right.
 * A message not listed here is shown as the server sent it.
 */
import { lang } from "./i18n";

const EN: Record<string, string> = {
  "Terjadi kesalahan.": "Something went wrong.",
  "Tidak dapat terhubung ke server.": "Cannot reach the server.",
  "Permintaan ditolak. Muat ulang halaman lalu coba lagi.": "Request refused. Reload the page and try again.",
  "Silakan masuk terlebih dahulu.": "Please sign in first.",
  "Verifikasi email Anda terlebih dahulu.": "Please verify your email first.",
  "Akun tidak ditemukan.": "Account not found.",
  "Akses dari jaringan ini diblokir. Hubungi admin Ventra jika ini keliru.": "Access from this network is blocked. Contact the Ventra admin if this is a mistake.",
  "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.": "Too many sign-ups from this network. Please try again in 1 hour.",
  "Kata sandi minimal 8 karakter.": "Password must be at least 8 characters.",
  "Email sudah terdaftar.": "This email is already registered.",
  "Alamat email ini tidak bisa menerima pesan. Periksa lagi alamatnya.": "This email address cannot receive mail. Please check it again.",
  "Link verifikasi tidak valid atau sudah dipakai.": "The verification link is invalid or has already been used.",
  "Link verifikasi sudah kedaluwarsa.": "The verification link has expired.",
  "Email verifikasi gagal dikirim. Coba lagi sebentar lagi.": "The verification email could not be sent. Please try again shortly.",
  "Terlalu banyak percobaan. Coba lagi nanti.": "Too many attempts. Please try again later.",
  "Email atau kata sandi salah.": "Incorrect email or password.",
  "Terlalu banyak permintaan. Coba lagi nanti.": "Too many requests. Please try again later.",
  "Link atur ulang tidak valid atau sudah dipakai.": "The reset link is invalid or has already been used.",
  "Link atur ulang sudah kedaluwarsa.": "The reset link has expired.",
  "Format email tidak valid.": "Invalid email format.",
  "Domain email tidak valid.": "Invalid email domain.",
  "Gunakan alamat email pribadi atau kantor, bukan email sementara.": "Please use a personal or work email, not a temporary one.",
  "Akun tamu dari jaringan ini sudah pernah dibuat. Daftar gratis untuk melanjutkan — hanya butuh 1 menit.":
    "A guest account was already created from this network. Sign up free to continue — it takes 1 minute.",
};

const PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Mungkin maksud Anda (@\S+)\?$/, (m) => `Did you mean ${m[1]}?`],
  [/^Tunggu (\d+) detik sebelum mengirim ulang\.$/, (m) => `Please wait ${m[1]} seconds before resending.`],
];

/** The message in the interface language, where a translation is known. */
export function localizeError(msg: string): string {
  if (lang() !== "en" || !msg) return msg;
  if (EN[msg]) return EN[msg];
  for (const [re, f] of PATTERNS) {
    const m = msg.match(re);
    if (m) return f(m);
  }
  return msg;
}
