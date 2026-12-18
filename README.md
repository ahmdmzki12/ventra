# VENTRA — From Complexity to Clarity.
Platform AI berbahasa Indonesia:
- **Beli dengan Cerdas** (fitur utama): memeriksa penjual dan penawaran online (tautan atau screenshot) dan mencari penawaran yang sama di toko lain.
- **Business Starter**: meriset peluang usaha, memeriksa pemasok, dan menghitung modal, margin, serta titik impas.

Dibangun dengan Node.js (Fastify) + React (TypeScript) + MySQL, siap untuk shared hosting Hostinger.
Riwayat migrasi dari versi Python: [docs/MIGRASI-NODE.md](docs/MIGRASI-NODE.md).

## Struktur
| Folder | Isi |
|---|---|
| `apps/api` | Backend Fastify (TypeScript): API, mesin misi, provider AI/pencarian |
| `apps/web` | Frontend React + Vite (TypeScript) |
| `packages/core` | Logika murni: hitungan, status risiko, kecocokan produk, peringkat (teruji) |
| `packages/shared` | Skema Zod dan tipe yang dipakai API dan web |
| `docs/` | Blueprint, ADR, standar penilaian, panduan deploy, catatan migrasi |

## Menjalankan (Node.js 22.12 atau lebih baru, Docker untuk database lokal)
    npm install
    npm run db:test && npm run db:dev   # MariaDB di Docker (port 3307)
    cp .env.example .env                # isi NODE_ENV=development, PORT=8000, DATABASE_URL, key
    npm run dev                         # API di :8000, web di http://localhost:5173
    npm test                            # semua tes
    npm run build && npm start          # mode produksi: satu server

## Deploy ke Hostinger shared hosting (Node.js Web App, paket Business)
Langkah lengkap (database, build settings, environment variables, Google Login, cek setelah deploy, pindah data dari
versi Python): [docs/DEPLOY-HOSTINGER.md](docs/DEPLOY-HOSTINGER.md).

Ringkas: framework Fastify, root directory `/`, build command `npm run build`, entry file `apps/api/dist/server.js`,
Node 22. Setelah deploy, `/health` harus menunjukkan `"database":"ready"`.

Alat bantu: `npm run deploy:prep -- --domain https://DOMAIN` (siapkan environment variables) dan
`npm run deploy:check [-- --url https://DOMAIN]` (periksa sebelum/sesudah deploy).

## Perintah lain
    npm run cli -- set-admin EMAIL                                  # jadikan admin (atau pakai ADMIN_EMAILS)
    npm run import:sqlite -- ../backend/data/ventra.db --sql out.sql  # data versi Python -> MySQL
