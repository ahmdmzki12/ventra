# Deploy Ventra ke Hostinger (shared hosting, paket Business)

Panduan langkah demi langkah. Hanya perlu hPanel dan akun GitHub; terminal/SSH tidak wajib.
Alasan teknis tiap pengaturan ada di [MIGRASI-NODE.md](MIGRASI-NODE.md#syarat-shared-hosting-hostinger-business-dan-cara-memenuhinya).

> Nama menu di hPanel bisa sedikit berbeda dari panduan ini karena Hostinger kadang mengubah tampilannya. Yang penting
> adalah nilai yang diisi.

## 0. Yang perlu disiapkan
- Kode di GitHub (repo `siaovan/ventra`), branch `main` berisi versi Node.js ini.
- Domain yang sudah terhubung ke paket Hostinger, misalnya `ventra.example.id` (contoh di bawah memakai alamat ini).
- Key yang sudah dipakai selama ini: Gemini (`GEMINI_API_KEY`), Tavily (`TAVILY_API_KEY`), Google OAuth
  (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`). Salin dari `.env` lokal **langsung ke hPanel**; jangan ditempel di chat,
  issue, atau file yang di-commit.
- Akun email untuk mengirim email verifikasi dan reset sandi: email Hostinger (`noreply@domain`) atau Gmail dengan
  *Sandi aplikasi*.

## 1. Buat database MySQL
hPanel → **Databases → MySQL Databases** → buat database dan user baru. Catat nama database, user, password, dan host
(biasanya `localhost`).

Bila nanti memakai wizard *Connect a database* di pengaturan aplikasi Node.js, `DATABASE_URL` diisi otomatis.
Kalau mengisi sendiri, formatnya:

    mysql://USER:PASSWORD@localhost:3306/NAMA_DATABASE

Karakter khusus di password harus di-*encode*: `@` → `%40`, `#` → `%23`, `/` → `%2F`, `:` → `%3A`.

Tabel **tidak perlu dibuat manual**: aplikasi membuatnya sendiri saat pertama kali berjalan.

## 2. Buat aplikasi Node.js
hPanel → **Websites → Add website → Node.js Web App** (atau menu *Node.js* pada situs yang ada) → pilih **Import Git
repository**, hubungkan GitHub, pilih repo `ventra`, branch `main`.

Isi build settings:

| Pengaturan | Nilai |
|---|---|
| Framework | Fastify (atau *Other*) |
| Root directory | `/` |
| Node.js version | 22 |
| Build command | `npm run build` |
| Entry file / start | `apps/api/dist/server.js` |

## 3. Isi Environment variables
Di pengaturan aplikasi → **Environment variables**. Kunci dari `.env.example` biasanya sudah ditambahkan otomatis;
isi nilainya:

| Variabel | Nilai |
|---|---|
| `PUBLIC_BASE_URL` | `https://ventra.example.id` (tanpa `/` di akhir) |
| `DATABASE_URL` | dari langkah 1 (atau otomatis dari wizard) |
| `GEMINI_API_KEY` | key Gemini |
| `LLM_TEXT_MODEL`, `LLM_VISION_MODEL`, `LLM_FALLBACK_MODELS` | sama dengan `.env` lokal |
| `TAVILY_API_KEY` | key Tavily |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | dari Google Cloud Console |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Email Hostinger: `smtp.hostinger.com`, `465`, alamat email, sandinya, `Ventra <noreply@domain>` |
| `ADMIN_EMAILS` | email Anda (dipisah koma bila lebih dari satu) |

**Jangan isi** `PORT`, `HOST`, dan `NODE_ENV`: Hostinger mengatur port sendiri, dan `NODE_ENV` kosong berarti mode
produksi (cookie aman, email tidak dicetak ke log).

Opsional: `UPLOAD_DIR` bila ingin screenshot disimpan di folder lain. Bawaannya `~/ventra-data/uploads`, di luar folder
aplikasi, jadi tidak terhapus saat redeploy.

## 4. Google Login
Google Cloud Console → **APIs & Services → Credentials** → OAuth client yang sama → tambahkan:
- Authorized JavaScript origins: `https://ventra.example.id`
- Authorized redirect URIs: `https://ventra.example.id/api/v1/auth/oauth/google/callback`

URI lokal (`http://localhost:8000/...`) boleh tetap ada agar pengembangan lokal masih jalan.

## 5. Deploy dan cek
Klik **Deploy**. Setelah selesai, buka:

    https://ventra.example.id/health

Hasil yang benar:

    {"status":"ok", ..., "database":"ready", "providers_missing":[]}

| Yang muncul di `/health` | Artinya | Perbaikan |
|---|---|---|
| `"database":"not_configured"` | `DATABASE_URL` kosong | Isi di langkah 3, lalu restart |
| `"database":"connecting"` atau `"error"` | Database belum bisa dihubungi | Cek user/password/nama database; karakter khusus di password sudah di-encode? Server mencoba ulang tiap 30 detik |
| `providers_missing` berisi `llm` | Gemini belum lengkap | Isi `GEMINI_API_KEY` dan `LLM_TEXT_MODEL` |
| `providers_missing` berisi `search` | Tavily belum diisi | Isi `TAVILY_API_KEY` |
| Halaman tidak terbuka sama sekali | Build gagal | Buka log build di hPanel; pastikan Node 22 dan build command `npm run build` |

## 6. Uji cepat setelah deploy
1. Buka `https://ventra.example.id`, daftar dengan email Anda (alamat di `ADMIN_EMAILS`).
2. Email verifikasi harus masuk (cek folder spam). Klik tautannya.
3. Buka **Panel admin → Sistem & email**: semua layanan "Aktif", lalu tekan **Kirim email tes**.
4. Keluar, lalu coba **Masuk dengan Google**.
5. Jalankan satu misi *Beli dengan cerdas* sampai laporan muncul.

Bila email tidak masuk, **Panel admin → Log error** menjelaskan penyebabnya (login SMTP ditolak, pengirim ditolak, dll.).

## 7. Pindahkan data dari versi Python (opsional)
Data lama ada di `backend/data/ventra.db` (SQLite) di komputer Anda. Akun lama tetap bisa masuk dengan sandi yang sama;
pengguna hanya perlu masuk sekali lagi. Database tujuan harus **masih kosong**: lakukan ini sebelum ada yang mendaftar
di situs baru.

Cara A, tanpa akses database dari luar (disarankan):

    npm install && npm run build
    npm run import:sqlite -- ../backend/data/ventra.db --sql ventra-data.sql

1. Pastikan aplikasi sudah pernah berjalan sekali di Hostinger (`/health` menunjukkan `"database":"ready"`), agar
   tabelnya sudah ada.
2. hPanel → **Databases → phpMyAdmin** → pilih database → **Import** → pilih `ventra-data.sql` → **Go**.
3. Hapus `ventra-data.sql` dari komputer setelah selesai, karena isinya data pengguna.

Cara B, langsung ke database (butuh *Remote MySQL* diaktifkan di hPanel untuk IP Anda):

    npm run import:sqlite -- ../backend/data/ventra.db --db "mysql://USER:PASSWORD@HOST:3306/NAMA_DATABASE"

Screenshot lama ikut dipindahkan bila ditambah `--upload-dir /home/USER_HOSTINGER/ventra-data/uploads --copy-to ./upload-pindah`.
Setelah itu, unggah isi folder `upload-pindah` ke `ventra-data/uploads` lewat File Manager. Screenshot otomatis dihapus
setelah 30 hari, jadi langkah ini boleh dilewati.

Misi yang sedang berjalan saat server lama dimatikan ditandai gagal; pemiliknya bisa menekan **Coba lagi**.

## 8. Memperbarui aplikasi
Push ke branch `main`, lalu **Redeploy** di hPanel (atau aktifkan auto-deploy). Perubahan struktur database dijalankan
otomatis saat start. Misi yang sedang berjalan saat redeploy dilanjutkan oleh proses baru dan diulang dari awal tanpa
memakai kuota lagi.

## 9. Admin tanpa terminal
- Menambah atau mencabut admin: ubah `ADMIN_EMAILS`, lalu restart. Daftar ini yang berlaku.
- Dengan SSH (bila tersedia): `npm run cli -- set-admin EMAIL`, `remove-admin EMAIL`, `set-plan EMAIL pro`.
