# VENTRA — From Complexity to Clarity.
Platform AI berbahasa Indonesia:
- **Beli dengan Cerdas** (fitur utama): memeriksa penjual dan penawaran online (tautan atau screenshot) dan mencari penawaran yang sama di toko lain.
- **Business Starter**: meriset peluang usaha, memeriksa pemasok, dan menghitung modal, margin, serta titik impas.

> **Sedang dimigrasi ke Node.js + React (TypeScript)** agar bisa di-deploy di Hostinger.
> Rencana dan status per fase: [docs/MIGRASI-NODE.md](docs/MIGRASI-NODE.md). Versi Python lama ada di `legacy/` sebagai acuan.

## Struktur
| Folder | Isi |
|---|---|
| `apps/api` | Backend Fastify (TypeScript): API, mesin misi, provider AI/pencarian |
| `apps/web` | Frontend React + Vite (TypeScript) |
| `packages/core` | Logika murni: hitungan, status risiko, kecocokan produk, peringkat (teruji) |
| `packages/shared` | Skema Zod dan tipe yang dipakai API dan web |
| `docs/` | Blueprint, ADR, standar penilaian, rencana migrasi |
| `legacy/` | Versi Python (dihapus setelah migrasi selesai) |

## Menjalankan (Node.js 22.12 atau lebih baru, Docker untuk database lokal)
    npm install
    npm run db:test && npm run db:dev   # MariaDB di Docker (port 3307)
    cp .env.example .env                # isi NODE_ENV=development, PORT=8000, DATABASE_URL, key
    npm run dev                         # API di :8000, web di http://localhost:5173
    npm test                            # semua tes
    npm run build && npm start          # mode produksi: satu server

## Deploy ke Hostinger shared hosting (Node.js Web App, paket Business)
Framework Fastify, root directory `/`, build command `npm run build`, entry file `apps/api/dist/server.js`, Node 22.
Hubungkan database lewat wizard hPanel dan isi variabel dari `.env.example`. Setelah deploy, `/health` harus
menunjukkan `"database":"ready"`. Syarat lengkap dan cara memenuhinya: [docs/MIGRASI-NODE.md](docs/MIGRASI-NODE.md#syarat-shared-hosting-hostinger-business-dan-cara-memenuhinya).
