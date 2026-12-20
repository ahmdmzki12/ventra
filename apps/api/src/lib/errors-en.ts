/**
 * English for the API's error messages. The code throws Indonesian (the default language); ApiError swaps in the English
 * text when the request asked for English. Keyed by the exact message, so one code with several messages still reads right.
 * A message missing here is sent in Indonesian (the test in test/i18n.test.ts checks every thrown message has an entry).
 */
export const ERRORS_EN: Record<string, string> = {
  "Akses dari jaringan ini diblokir. Hubungi admin Ventra jika ini keliru.": "Access from this network is blocked. Contact the Ventra admin if this is a mistake.",
  "Akun admin tidak bisa dihapus dari sini. Cabut dulu peran admin (ADMIN_EMAILS atau CLI).":
    "An admin account cannot be deleted from here. Remove the admin role first (ADMIN_EMAILS or the CLI).",
  "Akun admin tidak bisa dihapus dari sini. Cabut perannya dulu (ADMIN_EMAILS atau CLI).": "An admin account cannot be deleted from here. Remove its role first (ADMIN_EMAILS or the CLI).",
  "Akun ini sudah terverifikasi.": "This account is already verified.",
  "Akun tamu tidak memakai kata sandi.": "Guest accounts do not use a password.",
  "Akun tamu tidak punya email.": "Guest accounts have no email.",
  "Akun tidak ditemukan.": "Account not found.",
  "Alamat IP tidak valid.": "Invalid IP address.",
  "Alamat email ini tidak bisa menerima pesan. Periksa lagi alamatnya.": "This email address cannot receive mail. Please check it again.",
  "Anda tidak bisa menghapus akun Anda sendiri.": "You cannot delete your own account.",
  "Batas misi bulanan Anda sudah tercapai.": "You have reached your monthly mission limit.",
  "Data yang dikirim tidak valid.": "The data sent is not valid.",
  "Email atau kata sandi salah.": "Incorrect email or password.",
  "Email konfirmasi tidak cocok.": "The confirmation email does not match.",
  "Email sudah terdaftar.": "This email is already registered.",
  "Email tujuan tidak valid.": "Invalid recipient email.",
  "Email verifikasi gagal dikirim. Coba lagi sebentar lagi.": "The verification email could not be sent. Please try again shortly.",
  "File terlalu besar.": "The file is too large.",
  "Gunakan tombol Keluar untuk akun Anda sendiri.": "Use the Sign out button for your own account.",
  "Halaman ini khusus admin.": "This page is for admins only.",
  "Hanya misi yang gagal yang bisa dicoba lagi.": "Only failed missions can be retried.",
  "Hanya misi yang gagal yang bisa dijalankan ulang.": "Only failed missions can be run again.",
  "IP ini tidak sedang diblokir.": "This IP is not blocked.",
  "Input misi tidak valid.": "Invalid mission input.",
  "Itu IP Anda sendiri — memblokirnya akan mengunci Anda keluar.": "That is your own IP — blocking it would lock you out.",
  "Kata sandi baru minimal 8 karakter.": "The new password must be at least 8 characters.",
  "Kata sandi minimal 8 karakter.": "Password must be at least 8 characters.",
  "Kata sandi saat ini salah.": "The current password is incorrect.",
  "Ketik email akun Anda untuk konfirmasi.": "Type your account email to confirm.",
  "Laporan belum tersedia.": "The report is not available yet.",
  "Layanan AI atau pencarian belum dikonfigurasi di server.": "The AI or search service is not configured on the server yet.",
  "Link atur ulang sudah kedaluwarsa.": "The reset link has expired.",
  "Link atur ulang tidak valid atau sudah dipakai.": "The reset link is invalid or has already been used.",
  "Link verifikasi sudah kedaluwarsa.": "The verification link has expired.",
  "Link verifikasi tidak valid atau sudah dipakai.": "The verification link is invalid or has already been used.",
  "Misi tidak ditemukan.": "Mission not found.",
  "Misi tidak sedang menunggu input.": "The mission is not waiting for input.",
  "Paket tidak dikenal.": "Unknown plan.",
  "Permintaan ditolak. Muat ulang halaman lalu coba lagi.": "Request refused. Reload the page and try again.",
  "Permintaan tidak valid.": "Invalid request.",
  "Ringkasan tidak bisa dikirim untuk akun ini.": "A summary cannot be sent for this account.",
  "Screenshot tidak ditemukan.": "Screenshot not found.",
  "Silakan masuk terlebih dahulu.": "Please sign in first.",
  "Status misi berubah; coba lagi.": "The mission status changed; please try again.",
  "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.": "Too many sign-ups from this network. Please try again in 1 hour.",
  "Terlalu banyak percobaan. Coba lagi dalam 15 menit.": "Too many attempts. Please try again in 15 minutes.",
  "Terlalu banyak percobaan. Coba lagi nanti.": "Too many attempts. Please try again later.",
  "Terlalu banyak permintaan. Coba lagi nanti.": "Too many requests. Please try again later.",
  "Terlalu banyak screenshot.": "Too many screenshots.",
  "Terjadi kesalahan internal.": "An internal error occurred.",
  "Tidak ditemukan.": "Not found.",
  "User tidak ditemukan.": "User not found.",
  "Usulan ini sudah diputuskan.": "This proposal has already been decided.",
  "Usulan tindakan tidak ditemukan.": "Action proposal not found.",
  "Verifikasi email Anda terlebih dahulu.": "Please verify your email first.",
  "Akun tamu dari jaringan ini sudah pernah dibuat. Daftar gratis untuk melanjutkan — hanya butuh 1 menit.":
    "A guest account was already created from this network. Sign up free to continue — it takes 1 minute.",
  // email checks
  "Format email tidak valid.": "Invalid email format.",
  "Domain email tidak valid.": "Invalid email domain.",
  "Gunakan alamat email pribadi atau kantor, bukan email sementara.": "Please use a personal or work email, not a temporary one.",
  "Domain email ini tidak bisa menerima email. Periksa lagi alamatnya.": "This email domain cannot receive mail. Please check the address again.",
  // upload rejections (lib/image.ts UPLOAD_MSG)
  "File kosong.": "The file is empty.",
  "Jenis file tidak didukung. Gunakan PNG, JPEG, atau WebP.": "File type not supported. Use PNG, JPEG or WebP.",
  "Isi file tidak sesuai dengan jenisnya. Simpan ulang sebagai PNG atau JPEG lalu coba lagi.": "The file's content does not match its type. Save it again as PNG or JPEG and try again.",
  "Gambar rusak atau tidak bisa dibaca.": "The image is damaged or cannot be read.",
  "Gambar tidak bisa diproses. Gunakan PNG, JPEG, atau WebP.": "The image could not be processed. Use PNG, JPEG or WebP.",
  // database state
  "Database belum diatur di server (DATABASE_URL).": "The database is not set up on the server (DATABASE_URL).",
  "Server sedang menyiapkan database. Coba lagi sebentar lagi.": "The server is preparing the database. Please try again shortly.",
  "Database sedang tidak bisa dihubungi. Coba lagi sebentar lagi.": "The database cannot be reached right now. Please try again shortly.",
};

export const ERROR_PATTERNS_EN: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Tunggu (\d+) detik sebelum mengirim ulang\.$/, (m) => `Please wait ${m[1]} seconds before resending.`],
  [/^Misi dengan status (\S+) tidak dapat dijalankan\.$/, (m) => `A mission with status ${m[1]} cannot be started.`],
  [/^Mungkin maksud Anda (@\S+)\?$/, (m) => `Did you mean ${m[1]}?`],
  [
    /^Akun tamu hanya bisa menjalankan (\d+) misi\. Daftar gratis untuk 5 misi per bulan\.$/,
    (m) => `A guest account can run only ${m[1]} mission${m[1] === "1" ? "" : "s"}. Sign up free for 5 missions a month.`,
  ],
];

export function errorEn(msg: string): string {
  if (ERRORS_EN[msg]) return ERRORS_EN[msg];
  for (const [re, f] of ERROR_PATTERNS_EN) {
    const m = msg.match(re);
    if (m) return f(m);
  }
  return msg;
}
