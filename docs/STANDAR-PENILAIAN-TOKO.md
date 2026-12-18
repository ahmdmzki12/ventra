# Standar penilaian toko — fitur "Beli dengan Cerdas"

Dokumen ini menjelaskan cara VENTRA menilai toko atau penjual. Semua keputusan diambil oleh **kode** (`backend/src/ventra_core`), bukan oleh AI. AI hanya bertugas menyalin apa yang terlihat di halaman atau screenshot, lalu merapikan bahasanya.

## 1. Prinsip dasar

1. **Data harus benar-benar ada di sumber.** Untuk rating, jumlah ulasan, jumlah terjual, label toko, dan usia toko, AI wajib menyalin teks persis seperti yang tampil, misalnya `4.9`, `2,5rb penilaian`, `10RB+ terjual`, atau `Bergabung 4 tahun lalu`.
   - Angkanya dihitung oleh kode dari teks itu, bukan dari angka versi AI.
   - Jika teks tersebut tidak ditemukan di halaman yang dibaca, datanya dibuang. Ini mencegah AI mengarang angka.
2. **Ada tiga tingkat keyakinan untuk setiap data:**
   - *terbaca di halaman sumber*: terverifikasi.
   - *dari screenshot*: belum dapat diverifikasi.
   - *diisi pengguna*: belum diverifikasi.
3. **Asimetri kehati-hatian.**
   - Tanda peringatan **tetap dihitung** walaupun hanya berasal dari screenshot atau isian manual. Berhati-hati adalah sisi yang aman.
   - Tanda baik (rating tinggi, label resmi, toko lama) **hanya dihitung bila terverifikasi** di halaman sumber. Rating atau label yang hanya terlihat di screenshot dicatat sebagai "belum dapat diverifikasi" dan tidak menaikkan penilaian.
4. **Rating dikoreksi oleh jumlah ulasan.**
   - Rumusnya rata-rata Bayes dengan prior 4,0 dan bobot 25 ulasan. Rating 5,0 dari 3 ulasan tidak lebih baik daripada 4,8 dari 5.000 ulasan.
   - Data yang tidak diketahui tidak pernah dianggap baik.
5. **Label, rating, atau jumlah pengikut saja tidak pernah membuktikan toko aman.** Satu keluhan saja juga tidak pernah membuktikan penipuan.

## 2. Kategori hasil (aturan `ventra_core/risk.py`)

Aturan diperiksa berurutan:

| Urutan | Kategori | Syarat |
|---|---|---|
| 1 | **RISIKO TINGGI** | Ada indikator berat (mis. laporan penipuan) yang dikuatkan ≥2 sumber independen, **atau** ≥3 indikator sedang dengan bukti berbeda. |
| 2 | **INFORMASI BELUM CUKUP** | Identitas penjual belum dapat dipastikan, atau sumber independen kurang dari 2. |
| 3 | **WASPADA** | Ada salah satu dari: indikator sedang/berat; **≥2 tanda peringatan ringan yang berbeda** (aturan baru); perlindungan pembayaran belum terdokumentasi; kewajaran harga belum dapat dipastikan. Kewajaran harga butuh ≥3 harga pembanding produk identik. |
| 4 | **RISIKO LEBIH RENDAH** | Hanya jika tidak satu pun syarat di atas berlaku. |

Tanda positif tidak pernah menaikkan kategori. Tanda positif hanya ditampilkan sebagai "Sinyal positif" dan memengaruhi peringkat penawaran.

## 3. Tanda yang diperiksa dari data toko dan ulasan (`ventra_core/reviews.py`)

Semua tanda ini tingkatnya "ringan". Ambangnya adalah nilai awal dan perlu dikalibrasi.

| Tanda | Jenis | Ambang |
|---|---|---|
| Rating toko lebih rendah dari umumnya | peringatan | rating toko < 4,5 dari ≥30 penilaian |
| Rating produk rendah | peringatan | < 4,0 dari ≥20 ulasan |
| Rating tinggi tetapi ulasannya sangat sedikit | peringatan | ≥4,8 dari < 10 ulasan |
| Ulasan lebih banyak daripada jumlah terjual | peringatan | ulasan > 1,2 × terjual + 5 |
| Banyak ulasan yang isinya sama persis | peringatan | ≥40% dari ≥5 ulasan terbaca |
| Ulasan sangat singkat dan seragam bintang 5 | peringatan | ≥70% berisi ≤3 kata, semuanya bintang 5 |
| Toko baru dengan penjualan sangat tinggi | peringatan | bergabung < 3 bulan dan terjual ≥1.000 |
| Toko baru bergabung | peringatan | bergabung < 3 bulan |
| Rating produk didukung banyak ulasan | positif | ≥4,5 dari ≥100 ulasan |
| Rating toko tinggi dari banyak penilaian | positif | ≥4,8 dari ≥500 penilaian |
| Toko sudah lama aktif | positif | ≥24 bulan |
| Label resmi/terkurasi platform | positif | Mall, Official Store, LazMall, dsb. |

## 4. Standar yang wajib diikuti AI saat menilai bukti publik

Standar ini ada di prompt `trust` di `smart_purchase.py`:

1. **Entitas yang sama.** Sumber hanya dipakai jika jelas membahas toko ini: namanya sama dan detailnya konsisten (platform, kota, kontak, tautan toko). Nama mirip dianggap toko lain.
2. **Independen.** Iklan, halaman toko, unggahan, dan klaim penjual sendiri ("100% ori", "amanah") hanyalah klaim, bukan bukti. Halaman yang menyalin teks yang sama dihitung satu sumber. Artikel afiliasi atau SEO bukan bukti kepercayaan.
3. **Laporan penipuan** hanya dihitung bila ada pengalaman konkret dengan toko ini, misalnya barang tidak dikirim, barang palsu, atau uang hilang. Judul hasil pencarian seperti "penipu?" tidak dihitung.
4. **Jejak toko yang konsisten** butuh minimal 2 situs berbeda.
5. **Perlindungan pembayaran** hanya diakui bila transaksi lewat checkout platform atau rekber. Permintaan transfer langsung justru tanda peringatan.
6. Bila bukti tipis atau bertentangan, AI harus mengembalikan lebih sedikit indikator, bukan menebak.

Selain itu, penawaran yang dibuka langsung dari halaman marketplace dan dibayar lewat checkout platform dianggap memiliki perlindungan pembeli platform. Ini tidak berlaku jika penjual meminta transfer di luar aplikasi.

## 5. Peringkat penawaran (`ventra_core/ranking.py`)

1. **Syarat mutlak.** Produk harus identik (atau setara bila diizinkan), bukan "risiko tinggi", dan tidak diketahui habis.
2. **Bobot nilai:**
   - kecocokan produk 25%;
   - bukti tentang penjual 20%;
   - keamanan pembayaran 20%;
   - harga 15%;
   - garansi/retur 10%;
   - reputasi toko di marketplace 10%.
3. **Reputasi** hanya dihitung dari angka yang terverifikasi di sumber penawaran itu sendiri. Komponennya: rating terkoreksi 60%, volume terjual 25%, label 15%.
4. **Data yang tidak diketahui bernilai 0** dan dilaporkan sebagai "belum diketahui".
5. Laporan tidak pernah menampilkan skor mentah. Yang ditampilkan adalah rincian komponen beserta bobotnya.

## 6. Sumber pembanding dan harga pasar (`smart_purchase.py`, `ventra_core/compare.py`)

1. **Harga harus tertulis dalam Rupiah** di sumbernya ("Rp 45.000", "IDR 45000", "45.000 rupiah"). Harga mata uang lain (misalnya "£1,799") tidak pernah dibaca sebagai Rupiah.
2. **Jenis barang harus sama.** Bila jenis barang keduanya diketahui dan berbeda (sandal vs sepeda motor), penawaran ditolak. "Setara" hanya bila ada atribut yang cocok atau jenis barangnya sama.
3. **Hanya halaman toko.** Artikel berita, perbandingan ("vs", "daftar harga"), ulasan, wiki, dan video tidak dihitung sebagai penawaran walaupun menyebut harga. Halaman produk yang sudah dihapus ("tujuanmu nggak ada") juga diabaikan.
4. **Toko Indonesia didahulukan.** Halaman produk marketplace dibaca lebih dulu, lalu halaman produk toko sendiri. Toko luar negeri (domain negara lain atau folder seperti `/ca/`, `/de/`) diletakkan paling akhir.
5. **Harga yang aneh dinilai terhadap pasar**, bukan terhadap harga yang sedang dicek. Bila ada ≥3 pembanding, penawaran di luar 0,25–4× harga tengah dibuang.
6. **Harga pasar produk sejenis.** Selain mencari produk yang sama persis, AI mencari jenis barangnya tanpa merek (misalnya "sandal jepit anak") untuk melihat kisaran harga umum. Butuh minimal 3 harga yang tertulis dalam Rupiah. Hasilnya hanya gambaran harga, tidak pernah ditampilkan sebagai toko yang direkomendasikan.
7. **Harga jauh di atas pasar.** Bila harga yang dicek lebih dari 2,5× harga tengah (dari produk yang sama atau dari harga pasar produk sejenis), muncul tanda peringatan rendah "Harga jauh di atas harga pasar produk sejenis" dengan saran menanyakan harga final.
8. **Label toko** (Mall, Official Store, Star+) hanya dianggap terverifikasi bila tertulis tepat di samping nama toko pada isi halaman. Deskripsi meta halaman ("… di Toko X Mall") adalah teks SEO, bukan badge, sehingga tidak dihitung.
9. **Pembaca halaman.** Tokopedia dan situs lain yang dirender dengan JavaScript dibaca lewat Tavily Extract (`PAGE_READER=tavily`, memakai kredit Tavily). Bila halaman langsung hanya memberi data terstruktur tanpa blok toko, pembaca halaman dipakai sebagai pelengkap. Shopee tidak dapat dibaca langsung. Untuk tautan marketplace yang tidak terbaca, AI mencari listing itu di mesin pencari: hasil dengan nomor listing yang sama (mis. `i.242578876.3985713753`) atau yang mengutip judul listing. Harga dan angka dari hasil pencarian berstatus "dari hasil pencarian (belum dicek)": dipakai untuk analisis tetapi tidak pernah dihitung sebagai tanda baik. Pengguna hanya diminta mengisi data bila mesin pencari juga tidak menemukan apa pun.
10. **Kelompok pembanding.** "Lebih murah, penjual sebanding": harga total lebih rendah, risiko tidak lebih buruk, reputasi tidak lebih buruk dari 0,10. "Lebih mahal, indikator kualitas lebih kuat": selisih paling banyak `SMART_MAX_PREMIUM_PCT` (default 30%) dan unggul pada minimal 2 hal yang terverifikasi.

11. **Bukan toko lain:** listing yang sama (nomor listing sama walau judul di tautannya beda), produk lain dari toko yang sama, dan halaman daftar/pencarian marketplace (harga di sana milik banyak toko) tidak pernah dihitung sebagai alternatif. Nama platform ("Shopee", "Blibli") tidak dianggap nama toko dan tidak diselidiki sebagai penjual.
12. **Penjual berstatus Waspada karena tanda buruk nyata** (indikator negatif sedang/berat, atau ≥2 indikator ringan berbeda) tidak ditampilkan sebagai "lebih murah, penjual sebanding" atau "lebih mahal, lebih kuat", kecuali penawaran awal juga berstatus Waspada. Waspada yang hanya karena bukti belum lengkap (perlindungan pembayaran atau kewajaran harga belum terlihat) **tidak** membuat toko dibuang; kekurangannya ditulis "Penjual belum dapat dinilai sepenuhnya dari sumber publik".
13. **Peringatan dari toko/merek itu sendiri** tentang penipu yang mengatasnamakannya ("waspada penipuan yang mengatasnamakan Digimap") dan artikel umum soal modus penipuan bukan laporan terhadap toko tersebut dan tidak boleh dipakai sebagai indikator negatif.
14. **Bahasa yang menekan** hanya untuk kata yang mendesak membayar sekarang ("transfer hari ini juga", "stok terakhir, DP sekarang", "promo berakhir 1 jam lagi"). Kata promosi biasa ("terlaris", "best seller", "ready stock", "ori 100%") tidak dihitung; aturan ini juga dicek di kode, bukan hanya di prompt AI.
15. **Harga tidak terbaca:** tautan marketplace yang tidak bisa dibaca dan tidak terindeks tetap dianalisis tanpa meminta pengguna mengisi form; harga ditulis "belum diketahui", tidak ada rekomendasi beli, dan toko lain yang menjual produk sama ditampilkan termurah dulu. Harga listing hanya dipakai bila angkanya benar-benar tertulis di teks halaman/hasil pencarian. Harga ketik manual boleh "11.400.000", "Rp 11.400.000" atau "11400000".

## 7. Yang belum dikalibrasi

- Semua ambang dan bobot di atas adalah nilai awal. Nilai ini perlu diuji dengan sekumpulan kasus nyata (toko yang diketahui baik dan yang bermasalah).
- Halaman Shopee (dan sebagian Lazada) belum terbaca otomatis. Dalam kasus itu, datanya berasal dari screenshot, sehingga tanda baiknya tidak dihitung.
- Faktor 2,5× untuk "harga jauh di atas pasar" dan rentang 0,25–4× adalah nilai awal.
