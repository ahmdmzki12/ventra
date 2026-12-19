# Prompt untuk Claude Code: lanjutan perbaikan fitur "Beli dengan Cerdas" + pembanding lebih murah / lebih mahal

Salin seluruh isi di bawah garis ini ke Claude Code, dengan folder `ventra v2` sebagai direktori kerja.

---

Kamu melanjutkan perbaikan fitur **Beli dengan Cerdas** (`mission type = smart_purchase`) di repo VENTRA v2:
- backend FastAPI Python di `backend/src/ventra_api`
- logika murni di `backend/src/ventra_core`
- frontend vanilla JS di `backend/src/ventra_api/static/app.js` dan `styles.css`
- test pytest di `backend/tests`; jalankan dengan `cd backend && .venv/bin/python -m pytest -q` (sebelum pekerjaan ini dimulai: 143 test lulus)

Spesifikasi dasarnya ada di `docs/PROMPT-perbaikan-beli-cerdas.md`. Baca file itu dulu, lalu kerjakan **semua bagian A–I yang belum selesai** di sana, **ditambah fitur baru di bagian J** di bawah. Jika bagian J bertentangan dengan file itu, ikuti bagian J.

## Yang SUDAH dikerjakan (jangan ditulis ulang; pakai dan lengkapi)

1. `ventra_api/link_source.py`: `classify_link(url)` mengembalikan `{kind: marketplace|social|web_store|unsupported, platform, normalized_url, message}`. Shortlink sudah dikenali dan parameter pelacak dibuang. **Belum ada test.**
2. `ventra_api/pipeline_core.py`: `parse_count("10RB+ terjual")` → 10000, `parse_rating("4,9")` → `Decimal("4.9")`, `text_present(seen, text)` untuk memastikan angka benar-benar tertulis di sumber. **Belum ada test.**
3. `ventra_core/reviews.py`: `store_label_tier`, `bayes_rating` (rating dikoreksi jumlah ulasan), `reputation_score(rating, rating_count, sold, label)` 0..1 atau `None`, `analyze_reviews(...)` yang menghasilkan temuan bertingkat `low` (`few_reviews_high_rating`, `low_rating`, `strong_review_volume`, `reviews_exceed_sales`, `duplicate_reviews`, `generic_short_reviews`, `official_store_label`). **Belum ada test dan belum dipakai pipeline.**
4. `ventra_core/ranking.py`: `Offer.reputation` dan `Ranked.components` (rincian skor per komponen) sudah ditambahkan. Bobot baru: `match 0.25, credibility 0.20, safety 0.20, price 0.15, after_sales 0.10, reputation 0.10`. **Test `tests/core/test_ranking.py::test_unknown_subscores_count_as_zero_and_are_listed` harus diperbarui:** skor yang diharapkan menjadi `0.25*1 + 0.15*1 + 0.10*0.5`, dan `unknowns` kini juga berisi `reputation`.

Periksa dulu kode di atas. Perbaiki bila ada bug, tapi jangan ubah perilakunya tanpa alasan.

## Yang BELUM dikerjakan (lihat detail di `docs/PROMPT-perbaikan-beli-cerdas.md`)

- **C.** `MarketplaceDataProvider` beserta `NullMarketplaceProvider` (tanpa data contoh), konfigurasi `MARKETPLACE_PROVIDER` / `MARKETPLACE_API_KEY` di `config.py` dan `.env.example`, `Providers.marketplace`, ekstraksi JSON-LD (`Product`, `AggregateRating`, `Offer`) dan meta OpenGraph dari HTML (`FetchedPage.structured`, default `{}` supaya `FakeFetcher` di test tetap jalan), serta pengecekan `robots.txt` per domain (di-cache; kalau robots.txt gagal diambil, anggap diizinkan). Tangkap `ProviderError` dari search/LLM di `step_alternatives` dan `investigate`, lalu catat sebagai limitation. Halaman yang gagal dibuka dicatat beserta alasannya.
- **B.** Field data baru (`store`, `product`, `policy`, `reviews_sample`) di prompt LLM `listing` dan di `normalize_listing()`. Setiap field menyimpan nilai, teks seperti tampil, status (`verified` dari halaman/JSON-LD/provider; `unverified` dari screenshot/manual; `not_found`), dan `evidence_ids`. Angka dari teks halaman hanya diterima bila `text_present()` bernilai benar. Perluas `ManualListing` di `schemas.py` dan `provide_input` di `main.py` dengan `store_rating`, `review_count`, `sold`, `store_label`.
- **A + E.** Panggil `classify_link` di langkah baru "Mengenali sumber tautan", simpan hasilnya di `report.source_link`, dan beri pesan `NeedInput` spesifik platform. Untuk media sosial/sumber tidak terverifikasi: penilaian memakai indikator umum dan checklist langkah aman, lalu tetap mencari alternatif di marketplace.
- **D.** Langkah "Menganalisis ulasan" yang memakai `analyze_reviews`. Tambahkan kode temuannya ke `CATALOG` dan `IND_LABEL` di `smart_purchase.py` (semua `low`, sehingga tidak bisa membuat status menjadi "risiko lebih rendah").
- **F.** Kueri pencarian yang diarahkan ke platform (`site:tokopedia.com`, `site:shopee.co.id`, `site:lazada.co.id`, `"official store"`). LLM `offers` juga mengekstrak rating toko/produk, jumlah ulasan, terjual, label, dan retur/garansi; setiap angka divalidasi dengan `text_present`. Isi `Offer.reputation` dengan `reputation_score`.
- **G.** Laporan utama berisi tepat 7 bagian: Ringkasan penilaian, Detail produk dan toko, Sinyal positif, Hal yang perlu diwaspadai, Alternatif yang lebih meyakinkan, Sumber, dan Saran sebelum membayar. 16 bagian lama pindah ke `report.technical_sections` (dirender tertutup sebagai "Detail teknis").
  - Perbarui `runner.py` (jumlah bagian yang diharapkan 7) dan `validator.py` (claims di `technical_sections` juga dicek bahasanya dan evidence-nya).
  - Tambahkan `report.layout_version = 2`. Laporan lama di Riwayat (tanpa `layout_version`) tetap dirender dengan tampilan lama.
  - Semua label ke pengguna dalam bahasa Indonesia (`match_class`, `condition`, `payment_requested`, `availability`).
  - Jangan tampilkan angka skor tanpa rincian komponennya (pakai `Ranked.components`).
- **H.** Validasi URL di frontend, badge platform saat tautan ditempel (mirror sederhana `classify_link` di JS), field manual tambahan, pesan error per kondisi (404, 403/429, butuh login, tidak didukung, data kosong, layanan gangguan), tombol "Periksa tautan lain", tabel detail yang bertumpuk di layar ≤ 480px (pola `.t.stackable`), dan aksesibilitas (status tidak hanya lewat warna, `aria-live` pada progres).

## J. FITUR BARU: pembanding "Lebih murah" dan "Lebih mahal, indikator kualitas lebih kuat"

Tujuan: setelah menilai penawaran awal, tampilkan produk **yang sama** (identik; setara hanya jika pengguna mengaktifkan "Izinkan produk setara") dari penjual lain dalam dua kelompok.

### J1. Logika (fungsi murni di `ventra_core/compare.py` + test)
Buat `compare_offers(original, candidates, *, max_premium_pct=30, allow_equivalent=False) -> {"cheaper": [...], "premium": [...], "excluded": [...], "notes": [...]}`. Setiap kandidat membawa `total_cost`, `match_class`, `risk_status`, `reputation`, `rating`, `rating_count`, `sold`, `label_tier`, `warranty_return` (teks/flag), dan `evidence_ids`.

Gerbang wajib untuk kedua kelompok:
- `match_class` = `identical` (atau `equivalent` jika diizinkan; tandai jelas "setara, bukan identik" beserta atribut yang berbeda).
- `risk_status` bukan `high_risk`, dan stok tidak diketahui habis (`known_unavailable`).
- Harga total benar-benar tertulis di sumber (aturan `price_window` yang sudah ada).
- Kandidat dengan harga < 70% median pembanding tidak dimasukkan ke "Lebih murah". Masukkan ke `excluded` dengan alasan "harga jauh di bawah pasar, perlu diwaspadai" (pakai `price_vs_market`).

**Lebih murah** (`cheaper`): `total_cost` < total penawaran awal, dan kualitas sinyalnya **tidak lebih buruk secara berarti**:
- status risiko sama atau lebih baik, dan
- `reputation` ≥ reputasi awal − 0,10 (jika salah satunya tidak diketahui, tetap boleh masuk tapi wajib diberi catatan "reputasi belum dapat dibandingkan").

Urutkan dari hemat terbesar. Tampilkan selisih dalam Rp dan %.

**Lebih mahal, indikator kualitas lebih kuat** (`premium`): `total_cost` > total awal dan selisihnya ≤ `max_premium_pct` (konfigurasi `SMART_MAX_PREMIUM_PCT`, default 30). Kandidat wajib unggul secara nyata pada **minimal dua** sinyal terverifikasi berikut, dibanding penawaran awal:
- status risiko lebih baik;
- label toko lebih tinggi (mis. Mall/Official Store vs non-resmi);
- rating terkoreksi (`bayes_rating`) lebih tinggi ≥ 0,2 dengan jumlah ulasan ≥ 2× atau ≥ 100;
- penjualan ≥ 2× lipat;
- garansi resmi/retur tertulis jelas, sedangkan penawaran awal tidak.

Sinyal dari screenshot/manual (status `unverified`) tidak dihitung sebagai keunggulan. Urutkan dari jumlah keunggulan terbanyak, lalu dari selisih harga terkecil.

Output tiap kandidat: `merchant`, `url`, `total_cost`, `diff_rp`, `diff_pct`, `advantages` (daftar), `drawbacks` (daftar), `reason` (satu kalimat), `evidence_ids`, `match_class`, dan `notes` (mis. ongkir belum diketahui → total adalah estimasi minimum).

Jika penawaran awal adalah satu-satunya data atau tidak ada kandidat yang lolos, kembalikan daftar kosong beserta `notes` yang jujur. **Jangan pernah mengisi daftar dengan kandidat yang tidak lolos gerbang.**

### J2. Pencarian
- Kueri tambahan untuk produk yang sama: `"<merek model varian>" official store`, `"<…>" mall`, `"<…>" garansi resmi`, `"<…>" termurah`, ditambah kueri `site:` per marketplace dari bagian F. Tetap patuhi budget `max_searches` / `max_fetches`. Catat di limitations bila budget habis.
- Bila `MarketplaceDataProvider.search_offers` tersedia, pakai lebih dulu. Hasil search web menjadi pelengkap.

### J3. Laporan dan UI
- Bagian 5 "Alternatif yang lebih meyakinkan" diganti menjadi dua sub-bagian: **"Lebih murah dengan kualitas sebanding"** dan **"Lebih mahal, indikator kualitas lebih kuat"**. Masing-masing maksimal 3 kartu.
- Setiap kartu menampilkan:
  - nama toko dan badge platform/label;
  - total harga dan selisih ("Hemat Rp 250.000 (−8%)" / "+Rp 400.000 (+12%)");
  - "Yang lebih baik", "Kekurangan", dan "Kenapa layak dipertimbangkan";
  - tautan sumber;
  - label fakta vs perkiraan.
- Untuk kelompok premium, tambahkan kalimat "Apa yang Anda dapat dengan selisih harga ini", disusun dari daftar `advantages`.
- Jika kosong, tampilkan satu kalimat jujur, mis. "Belum ditemukan penawaran lebih murah yang kualitas sinyalnya sebanding." Jangan memaksakan rekomendasi.
- Teks disusun dari data terstruktur di kode. LLM hanya boleh merapikan bahasa, dan hasilnya wajib lolos `has_banned`.
- **Bahasa:** jangan pernah menulis "terjamin", "dijamin", "pasti asli", atau "100% aman". Gunakan "indikator kualitas lebih kuat", "rating lebih tinggi dari lebih banyak ulasan", "berstatus toko resmi di platform". Tambahkan pola "terjamin kualitas" / "kualitas terjamin" ke `BANNED` di `validator.py` beserta test-nya.
- Simpan hasil di `report.comparison = {cheaper, premium, excluded, notes, max_premium_pct}`, dan tampilkan pengaturan premium maksimal di laporan ("Batas selisih harga: 30%").

### J4. Test wajib untuk J
- Kandidat lebih murah dengan reputasi jauh lebih buruk tidak masuk `cheaper`.
- Kandidat < 70% median masuk `excluded`, bukan `cheaper`.
- Kandidat lebih mahal dengan hanya 1 keunggulan tidak masuk `premium`; dengan 2 keunggulan masuk.
- Kandidat dengan selisih > `max_premium_pct` tidak masuk `premium`.
- Sinyal `unverified` tidak dihitung sebagai keunggulan.
- Kandidat `high_risk` atau `rejected` tidak pernah muncul.
- Tanpa kandidat → daftar kosong + catatan.
- Test end-to-end pipeline dengan `FakeSearch` / `FakeLLM` (pola di `tests/test_pipeline.py`): laporan berisi `comparison` dengan minimal 1 kandidat lebih murah dan 1 premium, semua `evidence_ids` valid, dan validator `ok`.

## Test umum yang wajib (selain J4)
- `classify_link` untuk setiap pola domain, shortlink, IP/localhost, dan skema non-http.
- `parse_count`, `parse_rating`, `text_present`.
- `ventra_core/reviews.py`: setiap temuan, `bayes_rating`, dan `reputation_score` (unknown → `None`).
- Pipeline: (a) marketplace data lengkap, (b) fetch marketplace gagal → `NeedInput` spesifik platform, (c) tautan Facebook/Instagram → alur tidak terverifikasi + checklist, (d) search `ProviderError` → laporan tetap jadi dengan limitation, (e) tidak ada alternatif meyakinkan.
- Laporan selalu berisi 7 bagian, tanpa `null` atau teks Inggris mentah di bagian utama, dan laporan lama (16 bagian) tetap dirender.
- Perbarui test lama yang mengharapkan 16 bagian (`test_smart_purchase_end_to_end`, `base_report()` di `test_validator…`).
- Smoke test UI di `tests/ui` (render laporan baru pada lebar 375px dan desktop, tanpa error JS), jika Node tersedia.

## Aturan
- Ikuti pola dan gaya kode yang ada (`h()`, `chip()`, `glass card`, `details.sec`, `Ctx.task`, `ctx.add_evidence`, `untrusted()`).
- Keputusan penilaian ada di kode `ventra_core`. LLM hanya mengekstrak dan merapikan bahasa.
- Jangan mengakali login, CAPTCHA, anti-bot, atau ketentuan situs. Jangan meminta kredensial marketplace. Jangan membeli atau menghubungi penjual atas nama pengguna.
- Kunci API hanya di backend. Jangan pernah mengisi hasil dengan data contoh seolah-olah nyata.
- Jangan ubah fitur Business Starter atau fitur lain yang tidak berkaitan.
- Di akhir, jalankan seluruh test dan pastikan semuanya lulus. Jika ada test yang gagal, perbaiki; jangan dilewati.

## Setelah selesai, laporkan
1. File yang diubah/ditambah dan ringkasan perubahannya.
2. Alur kerja fitur dari tautan masuk sampai laporan (termasuk cara kelompok "lebih murah" dan "lebih mahal" dipilih).
3. Integrasi yang masih dibutuhkan (penyedia data marketplace, variabel `.env`) dan cara mengaktifkannya.
4. Keterbatasan yang tersisa (situs yang tidak terbaca otomatis, akurasi screenshot, bobot dan ambang yang belum dikalibrasi).
5. Perbarui `docs/ADR-0002-implementation-status.md`.
