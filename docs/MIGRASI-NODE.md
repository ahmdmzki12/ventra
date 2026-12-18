# Migrasi VENTRA ke Node.js + React (TypeScript)

Status: **berjalan** · Branch: `migrasi-node` · Mulai: 18 Des 2026

## Kenapa
- Hostinger (paket Business/Cloud, fitur *Node.js Web App*) tidak menjalankan Python.
- Struktur lama mencampur API, logika, dan frontend (satu `app.js` 1.500+ baris) sehingga sulit dikembangkan.

## Keputusan
| Hal | Pilihan | Alasan |
|---|---|---|
| Runtime | Node.js 22 LTS, TypeScript (strict) | Didukung Hostinger Node.js Web App |
| API | Fastify 5 | Cepat, dukungan TypeScript dan validasi skema bawaan |
| Database | MySQL (dari Hostinger) lewat Drizzle ORM + drizzle-kit | Tersedia di paket Hostinger; skema bertipe dan ada file migrasi |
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
│  │  │  └─ pipeline/          # mesin misi: runner, ctx, smart-purchase/, business-starter/, agent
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
├─ legacy/                     # kode Python lama, acuan selama migrasi (dihapus di Fase 7)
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
| **0. Fondasi** | Monorepo, TypeScript, Vitest, `.env.example`, Fastify `/health`, React kosong yang dilayani API, skrip `build`/`start` | `npm run build && npm start` membuka halaman React dan `/health`; bisa di-deploy ke Hostinger sebagai uji coba |
| **1. Core** | Port `ventra_core` (calc, risk, matching, ranking, reviews, compare) + parser (`parseMoney`, `parseCount`, `parseRating`, `textPresent`, `priceWindow`) + semua tesnya | Tes core setara dengan tes Python |
| **2. Data & Akun** | Skema MySQL (Drizzle) + migrasi, auth (daftar, masuk, tamu, sesi, CSRF), verifikasi email, lupa sandi, Google OAuth, profil, hapus akun, upload (cek isi file, hapus EXIF), kuota, log audit/error, blokir IP | Tes API auth/upload/kuota lulus terhadap MySQL uji |
| **3. Mesin misi** | State machine, event, evidence, runner latar belakang, provider (Gemini, Tavily, SafeFetcher + SSRF, page reader), budget per misi | Misi palsu berjalan sampai selesai dengan provider palsu |
| **4. Fitur** | Smart Purchase (listing, alternatif, penjual, perbandingan, laporan), agen AI tool calling, usulan tindakan, Business Starter, validator | Tes pipeline setara dengan `test_pipeline`, `test_agent`, `test_smart_*` |
| **5. Frontend** | Shell + tema, halaman publik, auth, onboarding, dashboard, form misi, layar progres, laporan (Smart & Bisnis), riwayat, harga, pengaturan | Semua rute versi lama ada di React; uji di HP dan desktop |
| **6. Admin** | Ringkasan, pengguna, misi, log, error, keamanan, sistem & email | Setara panel admin lama |
| **7. Rilis** | Uji end-to-end, panduan deploy Hostinger, skrip pindah data SQLite → MySQL, hapus `legacy/`, merge ke `main` | Aplikasi live di Hostinger |

## Catatan Hostinger (Node.js Web App)
- Build command: `npm ci && npm run build` · Start/entry: `npm start` (menjalankan `apps/api/dist/server.js`) · Node 22 (minimal 22.12, dibutuhkan Vite 8 dan Vitest 5).
- `package-lock.json` wajib ikut di-commit: `npm ci` memakainya agar versi paket di server sama persis.
- Variabel lingkungan diisi di hPanel, bukan di file yang di-commit.
- MySQL dibuat di hPanel → Databases; isi `DATABASE_URL`.
- Folder aplikasi bisa diganti saat redeploy: simpan upload di folder di luar folder aplikasi (`UPLOAD_DIR`).
- Misi berjalan di dalam proses Node. Bila Hostinger me-restart proses, misi yang sedang jalan ditandai gagal saat
  server mulai lagi (bisa dicoba ulang tanpa kuota tambahan).

## Log
- **18 Des 2026**: branch `migrasi-node` dibuat; kode Python dipindah ke `legacy/`; rencana ini ditulis; kerangka Fase 0 disiapkan.
- **18 Des 2026 — Fase 0 & 1 lulus.**
  - `npm run typecheck` bersih; `npm test`: 55 tes core + 8 tes API lulus; `npm audit`: 0 kerentanan.
  - Paket dinaikkan karena audit: `@fastify/static` 11, `zod` 4, `vitest` 5, `vite` 8, `@vitejs/plugin-react` 6.
  - `npm run build && npm start` (production) dicek dengan curl: `/health` 200, `/` dan deep link (`/riwayat`) menyajikan
    React dengan `no-cache`, `/assets/*` di-cache 1 tahun, `/api/...` yang tidak ada → 404 JSON, server listen di 0.0.0.0.
  - Bug lama ditemukan: `styles.css` versi Python punya satu `}` berlebih (baris 443). Browser mengabaikannya, Vite
    menolaknya; sudah dihapus di `apps/web/src/styles/global.css`.
  - Belum dicek: tampilan halaman di browser sungguhan, dan deploy uji coba ke Hostinger.
