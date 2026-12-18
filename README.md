# VENTRA — From Complexity to Clarity.
Platform AI berbahasa Indonesia untuk dua kebutuhan:
- **Business Starter**: meriset peluang usaha, memeriksa pemasok, dan menghitung modal, margin, serta titik impas.
- **Smart Purchase**: memeriksa penjual/penawaran online (screenshot atau tautan) dan mencari penawaran yang sama di tempat lain.

Setiap laporan menyertakan sumber, waktu pengecekan, dan pembeda yang jelas antara fakta, estimasi, dan asumsi.
Spesifikasi: `docs/VENTRA_Technical_Blueprint_for_Claude.md`. Status implementasi: `docs/ADR-0002-implementation-status.md`.

## Menjalankan (Mac, Python 3.12)
    cd backend
    python3.12 -m venv .venv && source .venv/bin/activate
    pip install -e ".[dev]"
    pytest -q                          # 143 tes otomatis, semua harus lulus

    cp ../.env.example .env            # lalu isi key di backend/.env (lihat di bawah)
    .venv/bin/python -m ventra_api     # buka http://localhost:8000
    # status konfigurasi: http://localhost:8000/health

Agar bisa dibuka perangkat lain di Wi-Fi yang sama: isi `HOST=0.0.0.0` di `.env`; alamatnya dicetak saat server mulai.

## Konfigurasi (`backend/.env`)
| Kebutuhan | Variabel | Cara mengisi |
|---|---|---|
| AI (wajib untuk misi) | `LLM_PROVIDER=gemini`, `GEMINI_API_KEY`, `LLM_TEXT_MODEL`, `LLM_FALLBACK_MODELS` | aistudio.google.com |
| Pencarian web (wajib) | `SEARCH_PROVIDER=tavily`, `TAVILY_API_KEY` | tavily.com |
| Beli dengan Cerdas | `PAGE_READER=tavily` (baca halaman JavaScript seperti Tokopedia lewat Tavily Extract, memakai kredit Tavily; kosongkan untuk mematikan), `SMART_MAX_PREMIUM_PCT=30`, `SMART_AGENT=1` (agen AI dengan tool calling; `0` = urutan tetap) | sudah ada nilai bawaan |
| Email (verifikasi, lupa sandi) | `SMTP_*`, `MAIL_FROM` | `python -m ventra_api setup-email` (App Password Gmail, diketik tersembunyi dan dites) |
| Login Google (opsional) | `GOOGLE_CLIENT_ID/SECRET` | `python -m ventra_api setup-google` (memandu langkah di Google Cloud Console) |
| Batas tamu & keamanan | `GUEST_MISSIONS`, `GUEST_PER_IP_DAYS`, `REGISTER_PER_HOUR`, `PASSWORD_RESET_MINUTES`, `EMAIL_DNS_CHECK` | sudah ada nilai bawaan |

Tanpa SMTP, aplikasi berjalan dalam **mode pengembangan**: link email tercetak di Terminal.
Login Apple membutuhkan akun Apple Developer berbayar dan domain HTTPS, jadi tombolnya disembunyikan sampai dikonfigurasi.

## Perintah admin
    python -m ventra_api set-admin email@anda.com      # buka panel admin (#/admin)
    python -m ventra_api remove-admin email@anda.com
    python -m ventra_api set-plan email@anda.com pro   # free | pro | team (pembayaran online belum ada)

Panel admin: ringkasan, pengguna (filter, ekspor CSV, kirim link atur ulang sandi), misi (batalkan/jalankan ulang),
log aktivitas, log error, keamanan (blokir IP, akun tamu per IP, bersihkan tamu), serta sistem & email (tes SMTP).

## Fitur utama
- Akun: daftar dengan verifikasi email, lupa kata sandi (link sekali pakai, 60 menit), ubah nama/sandi, hapus akun.
- Tamu: 1 misi, 1 akun tamu per jaringan, tanpa ekspor PDF.
- Laporan: 12 bagian, grafik skenario keuangan, sumber bertingkat keandalan, cetak/PDF ber-watermark.
- Paket: Free (5 misi/bln), Pro Rp50.000 (50 misi), Tim Rp100.000 (200 misi, hingga 5 anggota).
- Tampilan responsif (desktop, tablet, HP), mode gelap/terang, dapat dipasang sebagai aplikasi (PWA).

## Keamanan
- Kata sandi di-hash dengan scrypt; token sesi, verifikasi, dan atur ulang disimpan sebagai hash.
- Ada CSP ketat, proteksi CSRF, cookie HttpOnly, pembatasan percobaan login/daftar/lupa sandi, blokir IP, dan log audit.
- Link di email hanya memakai alamat server ini (aman dari Host-header injection).
- Jangan pernah memasukkan key ke kode, chat, atau Git; `.env` sudah ada di `.gitignore`. Ganti (rotate) key yang pernah tertempel.
- Produksi: `APP_ENV=production` (cookie Secure), pasang di belakang HTTPS, isi `PUBLIC_BASE_URL` dengan domain Anda.
  Mode produksi wajib memakai SMTP (server menolak jalan tanpa itu, supaya link verifikasi/reset tidak tercetak di log).
  Di balik reverse proxy di mesin lain, isi `FORWARDED_ALLOW_IPS` dengan IP proxy agar IP pengguna asli terbaca (batas tamu & login).

## Struktur
- `backend/src/ventra_core`: hitungan, status risiko, pencocokan produk, peringkat (murni, teruji).
- `backend/src/ventra_api`: API FastAPI, autentikasi, email, admin, alur misi, validator laporan, antarmuka web (`static/`).
- `backend/tests`: 143 tes otomatis.
- `supabase/migrations`: skema PostgreSQL untuk migrasi nanti (belum dipakai).

## Agen AI dan kendali manusia
Ringkasan untuk juri/peninjau ada di [docs/AGEN-AI-DAN-PERSETUJUAN.md](docs/AGEN-AI-DAN-PERSETUJUAN.md):
satu masalah dan satu pelanggan utama, alur kerja otonom dengan tool calling Gemini, dan titik persetujuan manusia.
