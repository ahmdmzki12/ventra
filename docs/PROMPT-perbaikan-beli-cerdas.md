# Prompt: Perbaikan lengkap fitur "Beli dengan Cerdas" (Smart Purchase) — VENTRA v2

Salin seluruh isi di bawah garis ini ke Claude Code / asisten coding.

---

Kamu bekerja di repo VENTRA v2 (backend FastAPI Python di `backend/src/ventra_api`, logika murni di `backend/src/ventra_core`, frontend vanilla JS di `backend/src/ventra_api/static/app.js` + `styles.css`, test pytest di `backend/tests`). Tugasmu memperbaiki fitur **Beli dengan Cerdas** (`mission type = smart_purchase`) agar memenuhi spesifikasi di bawah. Baca dulu file-file ini sebelum mengubah apa pun:

- `ventra_api/smart_purchase.py` — pipeline (step_listing, step_alternatives, investigate, build_report, make_summary)
- `ventra_api/pipeline_core.py` — Ctx, budget, evidence, `llm_json`, `search`, `fetch`, `price_window`
- `ventra_api/providers.py` — LLM (Gemini/Anthropic), search (Tavily/Brave), `SafeFetcher`
- `ventra_api/safe_url.py`, `ventra_api/schemas.py`, `ventra_api/validator.py`
- `ventra_core/risk.py`, `ventra_core/ranking.py`, `ventra_core/matching.py`, `ventra_core/calc.py`
- `static/app.js` — `smartForm()`, `pageNewSmart()`, `pageMission()`, `renderReport()`
- `backend/tests/test_pipeline.py`, `tests/core/*`, `tests/ui/*`
- `docs/ADR-0001-stack.md`, `docs/ADR-0002-implementation-status.md`

## Kondisi sekarang (hasil audit) dan yang harus diperbaiki

### A. Deteksi sumber tautan — BELUM ADA
Saat ini semua URL diperlakukan sama. Buat modul baru `ventra_api/link_source.py` dengan fungsi murni `classify_link(url) -> {"kind": "marketplace"|"social"|"web_store"|"unsupported", "platform": str|None, "normalized_url": str}`:
- Marketplace Indonesia: Shopee (`shopee.co.id`, `shope.ee`, `id.shp.ee`), Tokopedia (`tokopedia.com`, `tokopedia.link`), Lazada (`lazada.co.id`, `s.lazada.co.id`), Blibli, Bukalapak, TikTok Shop (`shop.tiktok.com`, `vt.tokopedia.com`), Zalora, dsb.
- Media sosial: Facebook (`facebook.com`, `fb.com`, `fb.me`, `m.facebook.com`), Instagram, WhatsApp (`wa.me`, `api.whatsapp.com`), TikTok non-shop, X/Twitter, Telegram.
- Lainnya → `web_store`. Skema non-http(s), IP/localhost, atau domain tanpa TLD → `unsupported` dengan pesan jelas.
- Buang parameter pelacak (`utm_*`, `spm`, `sp_atk`, dll.) saat normalisasi; jangan buang ID produk.
- Simpan hasil klasifikasi di laporan (`report.source_link`) dan gunakan untuk memilih alur (marketplace vs media sosial/tidak terverifikasi).
- Tambahkan test unit untuk tiap pola domain, termasuk shortlink dan subdomain.

### B. Data marketplace yang dinilai — SEBAGIAN BESAR BELUM ADA
`normalize_listing()` dan prompt LLM `listing` hanya mengambil merek/model/harga/nama penjual/ongkir/garansi/metode bayar/urgensi. Tambahkan field (semua opsional, `null` jika tidak ditemukan — jangan pernah menebak):
- `store`: `name`, `rating` (0–5), `rating_count`, `transactions_or_sold`, `label` (teks persis seperti tampil, mis. "Star", "Star+", "Mall", "Official Store", "Power Merchant Pro", "LazMall"), `joined_or_age_text`, `location`, `response_rate_text`, `followers`.
- `product`: `name`, `rating`, `review_count`, `sold_count` (simpan juga teks aslinya, mis. "10RB+ terjual"), `variants` (list), `stock_text`.
- `policy`: `return_policy_text`, `warranty_text`, `shipping_options` (list), `cod_available`.
- `reviews_sample`: maksimal 10 ulasan yang terbaca (teks + bintang), hanya jika terlihat di sumber.
- Untuk setiap field angka, simpan `*_text_as_seen` dan validasi seperti `price_window()` — angka hanya diterima bila teksnya benar-benar ada di halaman/screenshot (anti-halusinasi). Buat helper `parse_count("10RB+")`, `parse_rating("4,9")` di `pipeline_core.py` beserta test.
- Setiap field punya status tampilan: nilai, **"Tidak ditemukan"**, atau **"Tidak dapat diverifikasi"** (mis. hanya dari screenshot). Jangan menampilkan kosong/`null` mentah ke pengguna.
- Field input manual (`manual`) diperluas: rating toko, jumlah ulasan, terjual, label toko — opsional di form "Isi data manual".

### C. Pengambilan data marketplace — PERLU BATAS INTEGRASI
`SafeFetcher` hanya membaca HTML statis; halaman Shopee/Tokopedia/Lazada umumnya dirender JavaScript/dilindungi sehingga hampir selalu gagal ("too little readable text"). Jangan mengakali login, CAPTCHA, anti-bot, atau ketentuan situs.
- Buat antarmuka `MarketplaceDataProvider` di `providers.py` dengan metode `get_listing(url) -> ListingData | None` dan `search_offers(query, platform=None) -> list[OfferData]`, dikonfigurasi lewat `config.py` + `.env.example` (mis. `MARKETPLACE_PROVIDER=none|<nama>`, `MARKETPLACE_API_KEY=`). Kunci hanya di backend.
- Implementasi default `NullMarketplaceProvider` yang mengembalikan `None` (bukan data contoh). Jika provider `none`, pipeline lanjut dengan: (1) coba `SafeFetcher` + metadata publik (`<meta property="og:*">`, JSON-LD `schema.org/Product`, `AggregateRating`, `Offer`) — tambahkan ekstraksi JSON-LD/OG di `SafeFetcher`/helper terpisah; (2) jika gagal, minta screenshot/data manual via `NeedInput` dengan pesan spesifik platform (mis. "Halaman Shopee tidak bisa dibaca otomatis. Unggah screenshot halaman produk yang memperlihatkan rating toko, jumlah terjual, dan label toko.").
- Hormati `robots.txt` untuk fetch otomatis (cache per domain) dan tetap pakai validasi SSRF yang ada di setiap hop.
- Catat di `limitations` setiap sumber yang gagal dibuka beserta alasannya. Jangan pernah menulis "sudah diperiksa" untuk sumber yang gagal.
- Tangani `ProviderError` dari search/LLM di `step_alternatives` dan `investigate` (sekarang hanya `BudgetExceeded` yang ditangkap): turunkan menjadi limitation bila sebagian data masih bisa dipakai; gagalkan misi dengan pesan ramah + tombol "Coba lagi" bila tidak ada data sama sekali. Pastikan juga perilaku saat `build_search()` mengembalikan `None` (penyedia pencarian belum dikonfigurasi) jelas: laporan tetap jadi, bagian alternatif berisi "Pencarian alternatif belum tersedia di server ini."

### D. Analisis ulasan — BELUM ADA
Tambah langkah `step_reviews` (hanya jika ada `reviews_sample` atau `review_count`):
- Indikator heuristik berbasis kode (bukan opini LLM): rasio ulasan bintang 5 sangat tinggi dengan jumlah ulasan kecil, banyak ulasan sangat pendek/identik, rating tinggi tapi jumlah ulasan sangat sedikit, jumlah ulasan jauh melebihi/kurang dari angka terjual, ulasan yang menyebut produk berbeda.
- LLM boleh membantu menandai ulasan tidak relevan, tapi keputusan indikator ada di kode (pola sama seperti `ventra_core/risk.py`). Buat `ventra_core/reviews.py` + test.
- Tambahkan kode indikator baru ke `CATALOG`/`IND_LABEL` (mis. `review_pattern_suspicious` negatif-rendah, `strong_review_volume` positif-rendah, `official_store_label` positif-rendah, `store_rating_low` negatif-rendah, `new_store_high_volume` negatif-rendah). Label platform saja tidak boleh membuat status menjadi "risiko lebih rendah" tanpa syarat lain di `classify()`.

### E. Alur media sosial / sumber tidak terverifikasi — BELUM ADA
Jika `kind == "social"` atau data toko tidak bisa diperiksa:
- Laporan menjelaskan bahwa rating, penjualan, dan label toko tidak tersedia/belum terverifikasi.
- Nilai dengan indikator umum yang sudah ada + tambahan: identitas & riwayat penjual, kejelasan harga/spesifikasi, bukti produk (foto asli vs foto katalog), kebijakan pengembalian, metode pembayaran (transfer langsung/rekening pribadi = waspada, rekber/COD/checkout marketplace = lebih aman), harga tidak wajar, desakan transfer.
- Hasilkan **checklist langkah aman** (lihat bagian G) yang disesuaikan konteks.
- Tetap cari produk sama/setara di marketplace tepercaya sebagai alternatif.
- Gunakan bahasa "perlu diwaspadai" / "belum dapat diverifikasi"; jangan pernah menyebut penipu tanpa bukti kuat (validator `has_banned` tetap dipakai).

### F. Pencarian & pembandingan alternatif — PERLU DIPERKUAT
Sekarang: 3 kueri generik, kandidat diurutkan hanya oleh kecocokan + harga, skor kredibilitas dari pencarian nama penjual.
- Kueri ditargetkan ke platform (mis. `"<produk>" site:tokopedia.com`, `site:shopee.co.id`, `site:lazada.co.id`, `"official store"`), plus `MarketplaceDataProvider.search_offers` bila tersedia.
- Untuk tiap kandidat, ambil (bila tersedia dan terverifikasi di sumber) rating toko/produk, jumlah ulasan, terjual, label toko, ongkir, retur/garansi.
- Perluas `Offer` dan `rank_offers()` di `ventra_core/ranking.py` dengan sub-skor: kekuatan ulasan (rating **dikoreksi jumlah ulasan**, mis. Bayesian average — jangan rating mentah), volume penjualan, label/status resmi, kejelasan kebijakan retur/garansi, total biaya. Data tidak diketahui = 0 dan dilaporkan sebagai unknown (pola yang sudah ada). Bobot di satu tempat dan didokumentasikan.
- Kandidat hanya disebut "lebih meyakinkan" jika lebih unggul secara nyata pada indikator terverifikasi dan spesifikasinya identik/setara. Jika tidak ada, tulis: "Belum ditemukan alternatif yang cukup meyakinkan" — jangan memaksakan rekomendasi.
- Untuk tiap alternatif tampilkan ringkas: **lebih baik di mana**, **kekurangannya**, **alasan layak dipertimbangkan**, dan tautan sumber. Teks ini disusun dari data terstruktur (kode), LLM hanya merapikan bahasa dan dicek `has_banned`.
- Maksimal 3 alternatif ditampilkan; sisanya dapat dibuka.

### G. Format hasil — TIDAK SESUAI SPESIFIKASI
Laporan sekarang 16 bagian teknis + kartu penawaran; tidak ada "Sinyal positif", "Hal yang perlu diwaspadai", maupun "Saran sebelum membayar". Beberapa nilai tampil dalam bahasa Inggris mentah (`identical`, `new`, `bank_transfer`, "skor 0.73"). Ubah `build_report()` dan `renderReport()` agar tampilan utama berisi tepat 7 bagian ini (16 bagian lama boleh tetap ada di bawah sebagai "Detail teknis" yang tertutup secara default, atau dihapus bila redundan):

1. **Ringkasan penilaian** — 2–4 kalimat netral + kategori (Risiko lebih rendah / Waspada / Risiko tinggi / Informasi belum cukup) dengan tautan "Bagaimana kategori ini ditentukan?" yang menjelaskan aturan `classify()` dalam bahasa Indonesia sederhana. Jika menampilkan skor, tampilkan juga komponennya; jangan tampilkan angka skor tanpa penjelasan.
2. **Detail produk dan toko** — tabel: nama toko, nama produk, rating toko (+jumlah), rating produk (+jumlah ulasan), terjual/transaksi, label toko, harga, variasi, ongkir, retur/garansi, usia toko, lokasi. Tiap baris punya status (nilai / Tidak ditemukan / Tidak dapat diverifikasi) dan ikon/tautan ke sumbernya.
3. **Sinyal positif** — indikator positif dengan sumber.
4. **Hal yang perlu diwaspadai** — indikator negatif, data yang tidak tersedia, keterbatasan akses.
5. **Alternatif yang lebih meyakinkan** — hanya jika ada (lihat F); jika tidak, satu kalimat jujur.
6. **Sumber** — nama sumber + tautan yang bisa dibuka + informasi apa yang didukung sumber itu; tandai sumber yang gagal dibuka.
7. **Saran sebelum membayar** — checklist praktis sesuai konteks (marketplace: bayar lewat checkout resmi, jangan pindah ke chat/transfer di luar aplikasi, cek variasi & retur, simpan bukti, rekam video unboxing; media sosial: minta foto/video produk real-time dengan nama Anda, cek rekening di cekrekening.id, gunakan rekber/COD, jangan transfer DP karena desakan, dsb.).

Aturan umum:
- Pisahkan jelas **Fakta dari sumber** vs **Perkiraan/saran AI** (pakai `kind` yang sudah ada: fact / estimate / user_provided / unknown) dan tampilkan labelnya.
- Semua label ke pengguna dalam bahasa Indonesia (buat peta terjemahan untuk `match_class`, `condition`, `payment_requested`, `availability`).
- Disclaimer tetap: hasil bukan jaminan keamanan.
- Bahasa ramah, netral, tidak menakut-nakuti.

### H. UX & penanganan kondisi
- Validasi tautan di frontend sebelum submit (format URL, http/https, panjang) dengan pesan membantu; tampilkan badge platform yang terdeteksi saat pengguna menempel tautan (mis. "Terdeteksi: Tokopedia").
- Pesan khusus untuk: tautan tidak didukung, halaman privat/butuh login, halaman tidak ditemukan (404), akses diblokir (403/429), data kosong, layanan AI/pencarian sedang gangguan. Masing-masing dengan langkah berikutnya (unggah screenshot / isi manual / coba lagi).
- Kartu "Perlu informasi tambahan" (`NeedInput`) meminta field yang relevan dengan platform (mis. rating toko, terjual, label) — bukan selalu 3 field yang sama.
- Status proses: tambahkan langkah "Mengenali sumber tautan" dan "Menganalisis ulasan" ke event progres.
- Tombol "Coba lagi" sudah ada untuk misi gagal; tambahkan juga "Periksa tautan lain" di akhir laporan.
- Responsif ponsel & desktop: tabel detail menjadi daftar bertumpuk di layar kecil (pakai pola `.t.stackable` yang ada). Aksesibilitas: heading berurutan, status kategori tidak hanya lewat warna, tautan sumber punya teks deskriptif, `aria-live` untuk progres, semua kontrol bisa dipakai dengan keyboard.
- Jangan pernah meminta kredensial marketplace, jangan menghubungi penjual, jangan membeli atau bertindak atas nama pengguna. Jangan menampilkan data sensitif pengguna di laporan.

### I. Implementasi & kualitas
- Ikuti pola, gaya kode, komponen (`h()`, `chip()`, `glass card`, `details.sec`) dan gaya visual yang sudah ada. Jangan ubah fitur Business Starter atau fitur lain yang tidak berkaitan.
- Logika penilaian (indikator, kategori, ranking, analisis ulasan) tetap di `ventra_core` sebagai fungsi murni yang dapat dites; LLM hanya mengekstrak dan merapikan bahasa.
- Jangan pernah mengisi hasil dengan data contoh seolah-olah nyata. `sample-report.json` hanya untuk halaman "Contoh laporan" dan harus diberi label contoh; perbarui agar sesuai format 7 bagian baru.
- Jaga kompatibilitas laporan lama di Riwayat (laporan tanpa field baru tetap bisa dirender).
- Test yang wajib ditambah/diperbarui:
  - `classify_link` untuk semua pola domain & shortlink.
  - `parse_count`, `parse_rating`, validasi angka harus muncul di teks sumber.
  - `ventra_core/reviews.py` dan perluasan `ranking.py` (rating dikoreksi jumlah ulasan; data unknown tidak menaikkan skor; tidak ada alternatif → tidak ada rekomendasi).
  - Pipeline end-to-end dengan provider palsu: (a) marketplace dengan data lengkap, (b) marketplace yang fetch-nya gagal → `NeedInput` spesifik platform, (c) tautan Facebook/Instagram → alur tidak terverifikasi + checklist, (d) search provider error → laporan tetap jadi dengan limitation, (e) tidak ada alternatif meyakinkan.
  - Laporan selalu berisi 7 bagian, tidak ada `null`/teks Inggris mentah di bagian utama, dan tidak ada kata terlarang (`has_banned`).
  - Smoke test UI (`tests/ui`) untuk render laporan baru di lebar 375px dan desktop.
- Jalankan seluruh test (`pytest` di `backend/`) dan pastikan lulus.

## Setelah selesai, laporkan
1. Daftar file yang diubah/ditambah beserta ringkasan perubahannya.
2. Cara kerja fitur dari tautan masuk sampai laporan keluar.
3. Integrasi yang masih dibutuhkan (mis. penyedia data marketplace resmi/API afiliasi, kunci API, variabel `.env`), beserta cara mengaktifkannya.
4. Keterbatasan yang masih ada (situs yang tidak bisa dibaca otomatis, akurasi ekstraksi screenshot, bobot ranking yang belum dikalibrasi, dsb.).
5. Perbarui `docs/ADR-0002-implementation-status.md` dengan status terbaru fitur ini.
