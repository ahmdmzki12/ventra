# Setup deploy Ventra ke Hostinger (shared hosting, paket Business)

Panduan dari nol sampai situs live, lalu cara memperbarui. Yang dibutuhkan hanya hPanel, akun GitHub, dan komputer
yang berisi repo ini; terminal/SSH di Hostinger tidak wajib.
Alasan teknis tiap pengaturan ada di [MIGRASI-NODE.md](MIGRASI-NODE.md#syarat-shared-hosting-hostinger-business-dan-cara-memenuhinya).

> Nama menu hPanel bisa sedikit berbeda dari panduan ini karena Hostinger kadang mengubah tampilannya. Yang penting
> adalah nilai yang diisi.

## Ringkasan alur

| # | Di mana | Langkah | Selesai bila |
|---|---|---|---|
| 1 | Komputer | `npm run deploy:prep` menyiapkan environment variables dan data lama | Folder `.deploy/` berisi `hostinger.env` (+ `ventra-data.sql`) |
| 2 | Komputer | `npm run deploy:check` | Tidak ada ✗ selain yang memang diisi di hPanel |
| 3 | hPanel | Buat database MySQL | Nama database, user, dan password tercatat |
| 4 | hPanel | Buat Node.js Web App dari GitHub | Build settings terisi |
| 5 | hPanel | Isi environment variables | Semua nilai dari `hostinger.env` sudah masuk |
| 6 | Google Console | Tambah redirect URI | URI domain produksi tersimpan |
| 7 | hPanel | Deploy | `npm run deploy:check -- --url https://domain` tanpa ✗ |
| 8 | Situs | Uji cepat (daftar, email, Google, misi, admin) | Semua berhasil |
| 9 | hPanel | Impor data lama (opsional) | Akun lama bisa masuk |

## Alat bantu di repo

| Perintah | Fungsi |
|---|---|
| `npm run deploy:prep -- --domain https://DOMAIN [--admin EMAIL] [--data ../backend/data/ventra.db]` | Membuat `.deploy/hostinger.env` dari `.env` lokal dengan nilai produksi (`PUBLIC_BASE_URL` = domain; `NODE_ENV`, `PORT`, `HOST` dibuang; `DATABASE_URL` dikosongkan agar tidak memakai database lokal). Dengan `--data`, data versi Python ikut disiapkan sebagai `.deploy/ventra-data.sql`. Layar hanya menunjukkan kunci mana yang terisi, tidak menampilkan nilai rahasia. |
| `npm run deploy:check` | Sebelum deploy: memeriksa versi Node, `package-lock.json`, apakah `master` sudah sama dengan GitHub, apakah build berhasil, dan apakah `hostinger.env` lengkap dan aman (https, bukan localhost, bukan database Docker). |
| `npm run deploy:check -- --url https://DOMAIN` | Setelah deploy: memeriksa `/health` (database, Gemini, Tavily), halaman utama, rute halaman, Login Google, dan https. |
| `npm run import:sqlite -- ...` | Pindah data versi Python (dipakai oleh `deploy:prep --data`; lihat langkah 9). |

`.deploy/` tidak pernah ikut ke git (`.gitignore`). Isinya rahasia (key, sandi SMTP) dan data pengguna, jadi hapus
folder itu setelah deploy selesai.

## 1. Siapkan bahan di komputer

    npm install
    npm run deploy:prep -- --domain https://ventra.example.id --admin email-anda@gmail.com --data ../backend/data/ventra.db

Ganti `ventra.example.id` dengan domain Anda (contoh di bawah tetap memakai alamat ini). Nilai lain diambil dari `.env`
lokal, termasuk key Gemini, Tavily, Google, dan SMTP yang dipakai selama ini.

Hal yang perlu diperhatikan di `.deploy/hostinger.env`:
- **SMTP:** `.env` lokal memakai Gmail (`smtp.gmail.com`, port 587, *Sandi aplikasi*), dan itu bisa langsung dipakai.
  Bila ingin pengirim beralamat domain sendiri, buat email `noreply@domain` di hPanel lalu ganti nilainya: `SMTP_HOST=smtp.hostinger.com`,
  `SMTP_PORT=465`, `SMTP_USER`/`MAIL_FROM` = alamat itu, `SMTP_PASSWORD` = sandinya.
- **`ADMIN_EMAILS`:** harus berisi email Anda, kalau tidak, tidak ada yang bisa membuka panel admin.

## 2. Periksa kesiapan

    npm run deploy:check

Perbaiki setiap baris ✗. Satu catatan memang wajar pada tahap ini: `DATABASE_URL` masih kosong, karena nilainya baru
didapat di langkah 3.

## 3. Buat database MySQL
hPanel → **Databases → MySQL Databases** → buat database dan user baru. Catat nama database, user, dan password.

Wizard *Connect a database* di pengaturan aplikasi Node.js (langkah 5) mengisi `DATABASE_URL` otomatis. Kalau mengisi
sendiri, formatnya:

    mysql://USER:PASSWORD@localhost:3306/NAMA_DATABASE

Karakter khusus di password harus di-*encode*: `@` → `%40`, `#` → `%23`, `/` → `%2F`, `:` → `%3A`.

Tabel **tidak perlu dibuat manual**: aplikasi membuatnya sendiri saat pertama kali berjalan.

## 4. Buat aplikasi Node.js
hPanel → **Websites → Add website → Node.js Web App** (atau menu *Node.js* pada situs yang ada) → **Import Git
repository** → hubungkan GitHub → repo `siaovan/ventra`, branch `master`.

| Pengaturan | Nilai |
|---|---|
| Framework | Fastify (atau *Other*) |
| Root directory | `/` |
| Node.js version | 22 |
| Build command | kosongkan / *none* (hasil build `apps/*/dist` sudah ikut di repo). Kalau wajib diisi: `npm run build` |
| Entry file / start | `apps/api/dist/server.js` |

## 5. Isi environment variables
Pengaturan aplikasi → **Environment variables**. Salin setiap baris `KUNCI=nilai` dari `.deploy/hostinger.env`, dan
lewati baris yang nilainya kosong. Kunci dari `.env.example` biasanya sudah ada, jadi tinggal diisi nilainya.

Yang wajib benar:

| Variabel | Nilai |
|---|---|
| `PUBLIC_BASE_URL` | `https://ventra.example.id` (tanpa `/` di akhir) |
| `DATABASE_URL` | dari langkah 3 (atau otomatis dari wizard) |
| `GEMINI_API_KEY`, `LLM_TEXT_MODEL`, `LLM_VISION_MODEL`, `LLM_FALLBACK_MODELS` | dari file |
| `TAVILY_API_KEY` | dari file |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | dari file |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | dari file (lihat catatan SMTP di langkah 1) |
| `ADMIN_EMAILS` | email Anda |

**Jangan isi** `PORT`, `HOST`, dan `NODE_ENV`: Hostinger mengatur port sendiri, dan `NODE_ENV` kosong berarti mode
produksi (cookie aman, email tidak dicetak ke log).

Opsional: `UPLOAD_DIR`. Bawaannya `~/ventra-data/uploads`, di luar folder aplikasi, jadi screenshot tidak terhapus saat
redeploy.

## 6. Google Login
Google Cloud Console → **APIs & Services → Credentials** → OAuth client yang sama dengan `GOOGLE_CLIENT_ID` → tambahkan:
- Authorized JavaScript origins: `https://ventra.example.id`
- Authorized redirect URIs: `https://ventra.example.id/api/v1/auth/oauth/google/callback`

URI lokal (`http://localhost:8000/...`) biarkan tetap ada agar pengembangan lokal masih jalan.

## 7. Deploy dan periksa
Klik **Deploy**. Setelah selesai:

    npm run deploy:check -- --url https://ventra.example.id

Atau buka langsung `https://ventra.example.id/health`; hasil yang benar:

    {"status":"ok", ..., "database":"ready", "providers_missing":[]}

| Gejala | Artinya | Perbaikan |
|---|---|---|
| `"database":"not_configured"` | `DATABASE_URL` kosong | Isi (langkah 5), lalu restart aplikasi |
| `"database":"connecting"` atau `"error"` | Database tidak bisa dihubungi | Cek user, password, dan nama database; karakter khusus di password harus di-encode. Server mencoba ulang tiap 30 detik |
| `providers_missing` berisi `llm` | Gemini belum lengkap | Isi `GEMINI_API_KEY` dan `LLM_TEXT_MODEL` |
| `providers_missing` berisi `search` | Tavily belum diisi | Isi `TAVILY_API_KEY` |
| Situs tidak terbuka / 503 dari Hostinger | Build atau start gagal | Buka log build di hPanel; pastikan Node 22, build command kosong (atau `npm run build`), dan entry file `apps/api/dist/server.js` |
| Login Google: `redirect_uri_mismatch` | URI belum didaftarkan | Langkah 6; harus sama persis, termasuk `https` |
| Email gagal: *Tidak bisa terhubung ke server email* | Hostinger memblokir port SMTP keluar | Pakai API Brevo lewat https: isi `BREVO_API_KEY` (xkeysib-...) dan `MAIL_FROM` dengan sender yang terverifikasi di Brevo; SMTP_* boleh dikosongkan |
| Email verifikasi tidak masuk | SMTP ditolak | Panel admin → **Log error** menyebut penyebabnya; untuk Gmail pakai *Sandi aplikasi* |
| Setelah login langsung keluar lagi | Situs dibuka lewat `http` | Aktifkan SSL di hPanel; cookie login hanya dikirim lewat https |

## 8. Uji cepat setelah deploy
1. Buka situs, daftar dengan email yang ada di `ADMIN_EMAILS`.
2. Email verifikasi harus masuk (cek folder spam). Klik tautannya.
3. **Panel admin → Sistem & email**: semua layanan "Aktif"; tekan **Kirim email tes**.
4. Keluar, lalu coba **Masuk dengan Google**.
5. Jalankan satu misi *Beli dengan cerdas* sampai laporan muncul (1–3 menit).

## 9. Impor data versi Python (opsional)
Lakukan sebelum ada pengguna baru yang mendaftar: impor ditolak bila database sudah berisi data. Akun lama tetap bisa
masuk dengan sandi yang sama (format sandi sama); pengguna hanya perlu masuk sekali lagi. Misi yang sedang berjalan saat
server lama berhenti ditandai gagal, dan pemiliknya bisa menekan **Coba lagi**.

**Cara A, lewat phpMyAdmin (disarankan, tanpa akses database dari luar):**
1. Pastikan `.deploy/ventra-data.sql` sudah dibuat (langkah 1 dengan `--data`).
2. Pastikan aplikasi sudah pernah berjalan, yaitu langkah 7 sudah menunjukkan `"database":"ready"`, supaya tabelnya sudah ada.
3. hPanel → **Databases → phpMyAdmin** → pilih database Ventra → **Import** → pilih `ventra-data.sql` → **Go**.

**Cara B, langsung dari komputer** (aktifkan *Remote MySQL* di hPanel untuk IP Anda):

    npm run import:sqlite -- ../backend/data/ventra.db --db "mysql://USER:PASSWORD@HOST:3306/NAMA_DATABASE"

Screenshot lama tidak ikut dipindahkan secara bawaan (otomatis dihapus setelah 30 hari). Bila ingin ikut, tambahkan
`--upload-dir /home/USER_HOSTINGER/ventra-data/uploads --copy-to ./upload-pindah`, lalu unggah isi `upload-pindah`
ke `ventra-data/uploads` lewat File Manager.

## 10. Selesai: bereskan
- Hapus folder `.deploy/` di komputer (berisi key dan data pengguna).
- Simpan key hanya di hPanel dan `.env` lokal. Jangan pernah di chat, issue, atau file yang di-commit.

## Memperbarui aplikasi
1. Commit perubahan, lalu jalankan `npm test` dan `npm run deploy:check`.
2. Jalankan `npm run build`, commit folder `apps/*/dist` yang berubah, push ke `master`, lalu tekan **Redeploy** di hPanel (atau aktifkan auto-deploy).
3. `npm run deploy:check -- --url https://ventra.example.id`

Perubahan struktur database dijalankan otomatis saat aplikasi start. Misi yang sedang berjalan saat redeploy diambil
lagi oleh proses baru dan diulang dari awal tanpa memakai kuota lagi.

## Admin tanpa terminal
- Menambah atau mencabut admin: ubah `ADMIN_EMAILS` di hPanel, lalu restart. Daftar ini yang berlaku.
- Dengan SSH (bila tersedia): `npm run cli -- set-admin EMAIL`, `remove-admin EMAIL`, `set-plan EMAIL pro`.
