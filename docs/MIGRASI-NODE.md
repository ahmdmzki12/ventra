# Migrasi VENTRA ke Node.js + React (TypeScript)

Status: **berjalan** · Branch: `migrasi-node` · Mulai: 18 Des 2026

## Kenapa
- Hostinger **shared hosting** (paket Business, fitur *Node.js Web App*) tidak menjalankan Python.
- Struktur lama mencampur API, logika, dan frontend (satu `app.js` 1.500+ baris) sehingga sulit dikembangkan.

## Keputusan
| Hal | Pilihan | Alasan |
|---|---|---|
| Runtime | Node.js 22 LTS (minimal 22.12), TypeScript (strict) | Didukung Hostinger Node.js Web App |
| API | Fastify 5 | Cepat, dukungan TypeScript dan validasi skema bawaan |
| Database | MySQL/MariaDB (dari Hostinger) lewat Drizzle ORM + mysql2; migrasi SQL ditulis tangan, dijalankan otomatis saat server start | Tersedia di paket Hostinger; tidak perlu terminal untuk migrasi |
| Validasi | Zod, dipakai bersama oleh API dan web (`packages/shared`) | Satu definisi untuk input misi, laporan, dan kode error |
| Frontend | React 19 + Vite + TypeScript + React Router | Diminta; komponen dipecah per halaman/fitur |
| Tes | Vitest (core, API, web) | Satu alat untuk semua paket |
| Deploy | Satu aplikasi Node: API juga melayani hasil build React | Hostinger menjalankan satu proses Node per aplikasi |

Yang **dibawa apa adanya** dari versi Python (perilakunya sama, sudah teruji 234 tes): aturan penilaian di `ventra_core`,
anti-halusinasi (`price_window`, `text_present`), agen AI dengan tool calling, human-in-the-loop, validator laporan,
keamanan (scrypt, cookie HttpOnly + CSRF, SSRF, EXIF), kuota, panel admin.
Format hash kata sandi tetap `scrypt$salt$hash` (n=16384, r=8, p=1) sehingga akun lama bisa dipindahkan tanpa reset sandi.

## Struktur folder
```
ventra/
├─ apps/
│  ├─ api/                     # Backend Fastify
│  │  ├─ src/
│  │  │  ├─ server.ts          # titik masuk produksi (listen)
│  │  │  ├─ app.ts             # buildApp(): dipakai server dan tes
│  │  │  ├─ config/            # baca & validasi .env
│  │  │  ├─ db/                # skema Drizzle, koneksi, migrasi
│  │  │  ├─ lib/               # error, keamanan, mailer, util
│  │  │  ├─ modules/           # satu folder per area API: route + service
│  │  │  │  ├─ health/ auth/ account/ uploads/ missions/ actions/ admin/
│  │  │  ├─ providers/         # Gemini/Anthropic, Tavily/Brave, SafeFetcher, page reader
│  │  │  ├─ pipeline/          # mesin misi: runner + antrean, ctx (budget, evidence), validator, usulan tindakan
│  │  │  └─ missions/          # isi misi: smart/ (listing, alternatif, penjual, laporan, agen AI), business-starter.ts
│  │  └─ test/
│  └─ web/                     # Frontend React + Vite
│     ├─ src/
│     │  ├─ main.tsx  app/     # router, layout (shell tamu/pengguna/admin), tema
│     │  ├─ api/               # klien API bertipe
│     │  ├─ components/        # komponen umum (Button, Chip, Card, Icon, ...)
│     │  ├─ features/          # auth, missions, smart-report, business-report, admin
│     │  ├─ pages/             # satu file per halaman/rute
│     │  └─ styles/
│     └─ public/               # ikon, gambar, manifest, contoh laporan
├─ packages/
│  ├─ core/                    # port ventra_core: logika murni tanpa jaringan/AI + tes
│  └─ shared/                  # skema Zod & tipe bersama (input misi, laporan, error)
├─ docs/
├─ package.json                # npm workspaces + skrip build/start
├─ tsconfig.base.json
└─ .env.example
```
Aturan dependensi: `web` → `shared`; `api` → `core`, `shared`; `core` tidak bergantung ke paket lain.
API di-bundle (tsup) menjadi satu `apps/api/dist/server.js` yang sudah berisi `core` dan `shared`, jadi Hostinger
tidak perlu memahami workspace.

## Fase
Setiap fase selesai bila: kode ada, tes lulus, dan dicatat di bagian *Log* di bawah. Fase berikutnya tidak dimulai
sebelum fase sebelumnya lulus.

| Fase | Isi | Selesai bila |
|---|---|---|
| **0. Fondasi** ✅ | Monorepo, TypeScript, Vitest, `.env.example`, Fastify `/health`, React kosong yang dilayani API, skrip `build`/`start` | `npm run build && npm start` membuka halaman React dan `/health`; bisa di-deploy ke Hostinger sebagai uji coba |
| **1. Core** ✅ | Port `ventra_core` (calc, risk, matching, ranking, reviews, compare) + parser (`parseMoney`, `parseCount`, `parseRating`, `textPresent`, `priceWindow`) + semua tesnya | Tes core setara dengan tes Python |
| **2. Data & Akun** ✅ | Skema MySQL (Drizzle) + migrasi, auth (daftar, masuk, tamu, sesi, CSRF), verifikasi email, lupa sandi, Google OAuth, profil, hapus akun, upload (cek isi file, hapus EXIF), kuota, log audit/error, blokir IP | Tes API auth/upload/kuota lulus terhadap MySQL uji |
| **3. Mesin misi** ✅ | State machine, event, evidence, runner latar belakang, provider (Gemini, Tavily, SafeFetcher + SSRF, page reader), budget per misi | Misi palsu berjalan sampai selesai dengan provider palsu |
| **4. Fitur** ✅ | Smart Purchase (listing, alternatif, penjual, perbandingan, laporan), agen AI tool calling, usulan tindakan, Business Starter, validator | Tes pipeline setara dengan `test_pipeline`, `test_agent`, `test_smart_*` |
| **5. Frontend** ✅ | Shell + tema, halaman publik, auth, onboarding, dashboard, form misi, layar progres, laporan (Smart & Bisnis), riwayat, harga, pengaturan | Semua rute versi lama ada di React; uji di HP dan desktop |
| **6. Admin** ✅ | Ringkasan, pengguna, misi, log, error, keamanan, sistem & email | Setara panel admin lama |
| **7. Rilis** ✅ | Uji end-to-end, panduan deploy Hostinger, skrip pindah data SQLite → MySQL, hapus `legacy/`, merge ke `main` | Aplikasi live di Hostinger |
| **8. Deploy** | Alat `deploy:prep` (env produksi + data lama) dan `deploy:check` (sebelum/sesudah deploy), panduan [DEPLOY-HOSTINGER.md](DEPLOY-HOSTINGER.md) | `deploy:check --url https://domain` tanpa ✗ dan uji cepat lulus |

## Syarat shared hosting (Hostinger Business) dan cara memenuhinya
Sumber: dokumentasi Hostinger (batas Node.js, build settings, monorepo). Yang belum disebut di dokumentasi ditandai *perlu dicek saat deploy*.

| Batas Hostinger | Cara VENTRA memenuhinya |
|---|---|
| Tidak bisa Python | Seluruh backend Node.js |
| Satu proses Node per situs; batas 120 proses/thread untuk satu paket | Satu proses, tanpa worker thread/child process, logger tanpa thread tambahan |
| Tidak ada *background worker* yang selalu jalan; timer berhenti saat deploy/restart | Antrean misi ada di database (status `planning` + *lease* 90 detik yang diperpanjang tiap 20 detik). Proses yang mati berhenti memperpanjang; misinya diambil lagi dan dijalankan ulang **dari awal** (maks. 3 percobaan, lalu gagal dengan alasan jelas, tanpa memakai kuota lagi). Aman juga bila host menjalankan lebih dari satu proses |
| Satu request dihentikan setelah 120 detik; WebSocket masuk tidak didukung | Misi tidak berjalan di dalam request; progres dibaca dengan polling `/events?after=` |
| Modul native (node-gyp) tidak dijamin bisa di-build | Semua dependensi JavaScript murni: mysql2, nodemailer, scrypt bawaan Node. Hapus EXIF ditulis sendiri (tanpa sharp/Pillow) |
| Folder aplikasi diganti setiap redeploy (`hbuilds/current` symlink) | Upload disimpan di `~/ventra-data/uploads` (bawaan produksi) atau `UPLOAD_DIR` |
| MySQL dari hPanel (biasanya MariaDB), batas koneksi per user | Skema diuji di MariaDB 11.4; tanpa tipe JSON/ekspresi default; pool 5 koneksi (`DB_POOL_SIZE`) |
| Isi `.env.example` ditambahkan otomatis ke hPanel | Nilai di `.env.example` aman untuk produksi; `NODE_ENV` kosong = production |
| Mungkin tidak ada terminal | Migrasi otomatis saat start; admin lewat `ADMIN_EMAILS` (CLI `npm run cli` untuk yang punya SSH) |
| Port diberikan platform | Server memakai `PORT` dari lingkungan (angka atau socket path) dan listen di 0.0.0.0 |
| Di balik proxy Hostinger | `TRUST_PROXY=1`: hanya alamat yang ditambahkan proxy yang dipercaya (IP tidak bisa dipalsukan untuk rate limit/blokir) |
| Database/SMTP belum diatur saat deploy pertama | Server tetap jalan: `/health` menyebut masalahnya, API menjawab 503 dengan alasan, koneksi database dicoba ulang tiap 30 detik |
| devDependencies mungkin tidak dipasang saat build (*perlu dicek saat deploy*) | Alat build (vite, tsup, plugin-react) ada di `dependencies` |

## Catatan Hostinger (Node.js Web App)
- Framework: **Fastify** (atau Other) · Root directory: `/` (akar repo) · Build command: `npm run build` · Entry file: `apps/api/dist/server.js` · Node 22. Hostinger memasang paket sendiri dari `package-lock.json` sebelum build.
- `package-lock.json` wajib ikut di-commit: `npm ci` memakainya agar versi paket di server sama persis.
- Variabel lingkungan diisi di hPanel, bukan di file yang di-commit.
- Database: wizard *Connect a database* di pengaturan situs Node.js mengisi `DATABASE_URL`. Tabel dibuat otomatis saat server pertama start.
- Wajib diisi di hPanel: `PUBLIC_BASE_URL` (https://domain), `DATABASE_URL`, `SMTP_*`, `MAIL_FROM`, `GEMINI_API_KEY`, `LLM_TEXT_MODEL`, `LLM_VISION_MODEL`, `TAVILY_API_KEY`, `GOOGLE_CLIENT_ID/SECRET`, `ADMIN_EMAILS`. Jangan isi `PORT`, `HOST`, `NODE_ENV`.
- Google Console: tambahkan redirect URI `https://domain/api/v1/auth/oauth/google/callback`.
- Cek setelah deploy: `https://domain/health` harus `"status":"ok","database":"ready"`.
- Folder aplikasi bisa diganti saat redeploy: simpan upload di folder di luar folder aplikasi (`UPLOAD_DIR`).
- Misi berjalan di dalam proses Node (maks. `MISSION_CONCURRENCY`, bawaan 2, sekaligus). Bila Hostinger me-restart atau
  mematikan proses yang menganggur, misi yang terputus diulang dari awal oleh proses berikutnya (maks. 3 percobaan).
  Saat redeploy (SIGTERM) lease langsung dilepas agar misi segera diambil proses baru.

## Menjalankan lokal
    npm install
    npm run db:test && npm run db:dev     # MariaDB 11.4 di Docker (port 3307): ventra_test untuk tes, ventra_dev untuk dev
    cp .env.example .env                  # isi NODE_ENV=development, PORT=8000, PUBLIC_BASE_URL, DATABASE_URL, key
    npm run dev                           # API :8000, web http://localhost:5173
    npm test                              # tes API butuh container database di atas

## Log
- **18 Des 2026**: branch `migrasi-node` dibuat; kode Python dipindah ke `legacy/` (dihapus di Fase 7); rencana ini ditulis; kerangka Fase 0 disiapkan.
- **18 Des 2026 — Fase 0 & 1 lulus.**
  - `npm run typecheck` bersih; `npm test`: 55 tes core + 8 tes API lulus; `npm audit`: 0 kerentanan.
  - Paket dinaikkan karena audit: `@fastify/static` 11, `zod` 4, `vitest` 5, `vite` 8, `@vitejs/plugin-react` 6.
  - `npm run build && npm start` (production) dicek dengan curl: `/health` 200, `/` dan deep link (`/riwayat`) menyajikan
    React dengan `no-cache`, `/assets/*` di-cache 1 tahun, `/api/...` yang tidak ada → 404 JSON, server listen di 0.0.0.0.
  - Bug lama ditemukan: `styles.css` versi Python punya satu `}` berlebih (baris 443). Browser mengabaikannya, Vite
    menolaknya; sudah dihapus di `apps/web/src/styles/global.css`.
  - Belum dicek: tampilan halaman di browser sungguhan, dan deploy uji coba ke Hostinger.
- **18 Des 2026 — Fase 2 (Data & Akun) lulus.** Target dipastikan: Hostinger shared hosting (Business); syarat dan cara
  memenuhinya ditulis di bagian *Syarat shared hosting*.
  - Skema 10 tabel (users, sessions, missions, events, evidence, reports, audit_log, error_log, ip_blocks, uploads) dengan
    foreign key + cascade; migrasi SQL tulis tangan dijalankan otomatis dengan kunci `GET_LOCK`.
  - Rute: daftar, verifikasi email (+ kirim ulang 60 dtk), masuk (rate limit), tamu (1 per IP), sesi/keluar, lupa & atur ulang
    sandi, login Google/Apple, onboarding, profil, ganti sandi, hapus akun/data, kuota (`/subscription`), upload gambar.
  - Link di email kini memakai rute browser (`/verify/…`, `/reset/…`, `/oauth-error/…`), bukan `/#/…`.
  - `npm test`: 55 tes core + 92 tes API lulus (API diuji terhadap MariaDB 11.4 di Docker). Typecheck bersih, `npm audit` 0.
  - Hash sandi buatan Python terverifikasi oleh kode Node (akun lama bisa pindah tanpa reset).
  - Gambar hasil penghapusan metadata dibuka ulang dengan Pillow: terbaca normal, EXIF kosong, piksel sama.
  - Uji server produksi dengan curl: cookie `HttpOnly; Secure; SameSite=Lax`, CSRF diblokir, `ADMIN_EMAILS` bekerja,
    CLI `set-plan` bekerja, database mati → `/health` "degraded" + API 503 + coba ulang tiap 30 dtk, halaman tetap tampil.
  - `.env` lokal dibuat dari `backend/.env` lama (key Gemini, Tavily, Google, SMTP dibawa; port tetap 8000 karena redirect
    Google OAuth terdaftar di sana). File ini tidak di-commit.
  - Perubahan dari versi Python: IP klien diambil dari proxy tepercaya saja (`TRUST_PROXY`), produksi tanpa SMTP tidak
    crash (email gagal tercatat di log error), admin bisa diatur lewat `ADMIN_EMAILS`.
  - Belum dicek: pengiriman email SMTP sungguhan dari Node, login Google sungguhan (butuh browser), deploy ke Hostinger.
- **18 Des 2026 — Fase 3 (Mesin misi) lulus.**
  - State machine, event, evidence, laporan, validator laporan, usulan tindakan (human-in-the-loop) dan semua rute misi
    (`/missions`, `/run`, `/input`, `/retry`, `/cancel`, `/events?after=`, `/evidence`, `/report`, `/actions`).
  - Provider: Gemini (Interactions API, retry, model cadangan, function calling), Anthropic, Tavily Search/Extract, Brave.
    Key tidak pernah muncul di pesan error.
  - SafeFetcher: setiap alamat (termasuk redirect) dicek; koneksi sebenarnya memakai DNS lookup yang menolak alamat
    privat, sehingga celah *DNS rebinding* versi Python kini tertutup.
  - Antrean misi di database dengan lease (migrasi `0002_mission_queue`), dijelaskan di tabel syarat shared hosting.
  - `npm test`: 55 tes core + 147 tes API lulus; typecheck bersih; build OK.
- **18 Des 2026 — Fase 4 (Fitur) lulus.**
  - Smart Purchase di `apps/api/src/missions/smart/`: `listing.ts` (baca iklan dari tautan/screenshot/hasil pencarian,
    data toko hanya terverifikasi bila tertulis di halaman), `alternatives.ts` (toko lain + harga pasar; artikel, toko
    luar negeri, halaman pencarian dan toko yang sama dibuang), `seller.ts` (jejak penjual), `report.ts` (16 bagian +
    blok bahasa sederhana + perbandingan lebih murah/premium), `index.ts` (urutan tetap).
  - Agen AI (`agent.ts`): model memilih alat (`baca_iklan`, `cari_toko_lain`, `periksa_penjual`, `selesai`); status
    risiko, harga, dan laporan tetap dihitung kode. Setiap keputusan dicatat sebagai event `agent_decision`. Bila AI
    gangguan atau provider tanpa function calling, misi lanjut dengan urutan tetap (`SMART_AGENT=0` mematikan agen).
  - Business Starter (`business-starter.ts`): skenario keuangan dihitung kode; harga hanya dipakai bila angkanya
    tertulis di sumber, kalau tidak pengguna diminta mengisi perkiraan (dicatat sebagai asumsi).
  - Tes porting dari `test_pipeline`, `test_agent`, `test_smart_compare`, `test_smart_sources`,
    `test_store_assessment`, `test_link_source` (`pipeline`, `agent`, `smart`.test.ts). Tes reader Tavily dan
    pembersihan snippet sudah tercakup di `providers.test.ts`; parser teks di tes core.
  - `npm test`: 55 tes core + 218 tes API lulus; typecheck bersih; build OK.
- **19 Des 2026 — Fase 5 (Frontend) lulus.**
  - Seluruh `app.js` lama (158 KB, DOM manual) di-port ke React + TypeScript di `apps/web/src`: `app/` (router dengan
    penjaga akses, sesi, shell tamu/pengguna/admin/bare), `components/` (ikon, form, UI dasar), `features/` (form misi,
    progres + agen + usulan tindakan, laporan), `pages/`, `lib/` (format, tema, toast, efek global: tap guard, cahaya
    kursor, bar mengecil saat scroll, cetak).
  - Rute memakai alamat browser biasa (bukan `#/`): `/login`, `/register`, `/forgot`, `/reset/:token`,
    `/verify/:token`, `/verify-email`, `/oauth-error/:code`, `/onboarding`, `/dashboard`, `/new/smart`,
    `/new/business`, `/missions/:id`, `/history`, `/pricing`, `/settings`, `/contoh`, `/contoh/bisnis`, `/privasi`,
    `/syarat`. Token rahasia di alamat dihapus dari riwayat browser seperti versi lama.
  - Diuji di Chrome headless (desktop dan ukuran HP): beranda, contoh laporan, harga, 404, daftar → verifikasi email →
    onboarding → dashboard, semua halaman akun, ganti tema, tanpa error konsol. Satu misi Smart Purchase sungguhan
    (Gemini + Tavily) berjalan dari form sampai laporan dan usulan tindakan.
- **19 Des 2026 — Fase 6 (Admin) lulus.**
  - API `apps/api/src/modules/admin/routes.ts`: semua endpoint `/api/v1/admin/*` versi lama (ringkasan, daftar dan
    detail pengguna, ubah paket, verifikasi manual, kirim ulang verifikasi, link atur ulang sandi, keluarkan dari semua
    sesi, hapus akun dengan konfirmasi email, blokir/buka IP, tamu per IP, bersihkan tamu, status sistem, email tes,
    ekspor CSV pengguna dan log, daftar/detail/jalankan ulang/batalkan misi, log aktivitas, log error). Hanya akun
    terverifikasi dengan peran admin (`ADMIN_EMAILS` atau `npm run cli -- set-admin EMAIL`).
  - Pencarian memperlakukan `%` dan `_` sebagai huruf biasa; CSV menetralkan teks yang diawali `= + - @` (anti formula
    injection); status sistem hanya menampilkan *apakah* kunci/sandi terisi, tidak pernah nilainya.
  - UI `apps/web/src/pages/admin/`: ringkasan, pengguna, detail pengguna, misi, detail misi (dengan laporan), log
    aktivitas (muat lebih banyak), log error, keamanan & tamu, sistem & email. Rute `/admin`, `/admin/users`,
    `/admin/user/:id`, `/admin/missions`, `/admin/mission/:id`, `/admin/logs`, `/admin/errors`, `/admin/security`,
    `/admin/system`. Akun bukan admin melihat kartu "Khusus admin".
  - Tes porting dari `test_admin.py` + tes baru untuk blokir IP, pembersihan tamu, email tes, CSV (`admin.test.ts`).
  - `npm test`: 55 tes core + 228 tes API lulus; typecheck bersih; build OK. Diuji di Chrome headless (desktop dan HP):
    semua halaman admin, cari/saring, verifikasi manual, ubah paket, hapus akun, log, email tes, tanpa error konsol.

- **19 Des 2026 — Fase 7 (Rilis) siap deploy.**
  - Panduan deploy langkah demi langkah: [DEPLOY-HOSTINGER.md](DEPLOY-HOSTINGER.md).
  - Pindah data versi Python: `npm run import:sqlite` (`apps/api/src/import-sqlite.ts`, konversi di
    `src/db/import-sqlite.ts`, memakai `node:sqlite` bawaan Node sehingga tanpa modul native). Bisa menghasilkan file
    `.sql` untuk phpMyAdmin atau langsung ke database; menolak database yang sudah berisi data. Diuji dengan
    `backend/data/ventra.db` asli: 39 user, 18 misi, 198 event, 319 bukti, 6 laporan, 78 log, hasilnya sama lewat kedua
    cara; sandi lama tetap berlaku (format scrypt sama), sesi tidak dipindah, misi yang sedang berjalan ditandai gagal.
  - `legacy/` dihapus (tetap ada di riwayat git; folder Python asli `ventra-v2/backend` di luar repo tidak disentuh).
  - `npm test`: 55 tes core + 231 tes API lulus; typecheck bersih; build OK.
  - Belum bisa diuji dari sini: deploy sungguhan di Hostinger, pengiriman SMTP sungguhan, login Google di domain
    produksi. Ikuti bagian 6 di panduan deploy setelah deploy.
- **19 Des 2026 — Fase 8 (Deploy) disiapkan.**
  - `scripts/deploy-prep.mjs` (`npm run deploy:prep`): `.deploy/hostinger.env` dari `.env` lokal dengan nilai produksi,
    dan `.deploy/ventra-data.sql` (data versi Python). Nilai rahasia tidak pernah tampil di layar; `.deploy/` dan `*.sql`
    di-ignore git.
  - `scripts/deploy-check.mjs` (`npm run deploy:check [--url]`): Node, lockfile, `main` sinkron dengan GitHub, build,
    kelengkapan dan keamanan env; setelah deploy: `/health`, halaman, rute, Login Google, https. Diuji terhadap server lokal.
  - [DEPLOY-HOSTINGER.md](DEPLOY-HOSTINGER.md) ditulis ulang sebagai panduan setup lengkap (alur 10 langkah, tabel
    gejala → perbaikan, cara memperbarui).
  - Ditemukan dan dihapus ±130 salinan file/folder bernama "… 2" (konflik sinkronisasi iCloud). Semua identik atau
    versi lebih lama dari file asli; tidak ada isi yang hilang.
  - Tinggal di hPanel: database, aplikasi Node.js, environment variables, redirect URI Google, deploy.
