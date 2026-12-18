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

## Menjalankan (Node.js 22.12 atau lebih baru)
    npm install
    cp .env.example .env          # isi key di .env
    npm run dev                   # API di :3000, web di http://localhost:5173
    npm test                      # semua tes
    npm run build && npm start    # mode produksi: satu server di http://localhost:3000

## Deploy ke Hostinger (Node.js Web App)
Build command `npm ci && npm run build`, start `npm start`, Node 22. Isi variabel dari `.env.example` di hPanel.
Detail lengkap di [docs/MIGRASI-NODE.md](docs/MIGRASI-NODE.md#catatan-hostinger-nodejs-web-app).
