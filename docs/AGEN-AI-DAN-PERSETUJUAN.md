# Ventra: agen AI dan kendali manusia

Dokumen ini memetakan Ventra ke syarat kategori Software Development: aplikasi fungsional dengan agen AI yang
mengeksekusi aksi secara otonom (bukan sekadar chatbot), tetap membutuhkan persetujuan manusia untuk aksi penting,
dengan satu masalah utama dan satu pelanggan utama.

## 1. Satu masalah, satu pelanggan

- **Pelanggan utama:** pembeli online di Indonesia yang akan membeli barang bernilai cukup tinggi (HP, kamera,
  elektronik) di marketplace, toko online, atau dari iklan media sosial.
- **Masalah utama:** sebelum membayar, pembeli sulit memastikan apakah penjualnya bisa dipercaya dan apakah harganya
  wajar. Mengecek sendiri berarti membuka banyak toko, membaca ulasan, dan mencari jejak penjual satu per satu.
- **Fitur utama:** *Beli dengan cerdas*. Pembeli mengirim tautan atau screenshot iklan, lalu menerima laporan bersumber:
  status risiko penjual, harga pasar, dan penawaran yang sama di toko lain.
- *Business Starter* tetap ada sebagai fitur tambahan dan ditandai demikian di aplikasi.

## 2. Alur kerja otonom (tool calling)

Kode: `backend/src/ventra_api/agent.py`. Model: Gemini lewat Interactions API dengan *function calling* native
(`tools` berjenis `function`; balasan `function_call` dijawab dengan `function_result`).

| Alat | Yang dikerjakan |
|---|---|
| `baca_iklan` | Membaca tautan/screenshot: produk, harga, toko, rating, terjual, cara bayar |
| `cari_toko_lain` | Mencari produk yang sama di toko lain dan harga pasar. Pencarian kedua dengan kata kunci pilihan AI hanya bila hasil pertama < 3 penawaran |
| `periksa_penjual` | Memeriksa jejak penjual alternatif yang dipilih AI (maks. 3) |
| `selesai` | AI memutuskan datanya sudah cukup |

Yang **diputuskan AI**: alat mana yang dipanggil, apakah perlu mencari ulang, penjual alternatif mana yang layak
diperiksa, dan kapan berhenti. Setiap pemanggilan menyertakan *alasan* yang tampil langsung di layar progres
("Keputusan agen AI") dan tersimpan sebagai jejak di laporan ("Cara agen AI mengerjakan misi ini").

Yang **tetap dihitung kode** (tidak bisa diubah AI): status risiko penjual, harga (harus tertulis di sumber),
perbandingan biaya, aturan "penjual Waspada tidak direkomendasikan", dan validasi laporan. Hasil alat dikirim ke AI
sebagai data, bukan perintah, sehingga teks di halaman toko tidak bisa menyetir agen.

Batas: maks. 7 giliran AI, 2 pencarian toko lain, 3 penjual alternatif, ditambah kuota pencarian/AI per misi.
Bila layanan AI gangguan, misi otomatis dilanjutkan dengan urutan tetap (`agent_fallback`) dan tidak gagal.
`SMART_AGENT=0` mematikan agen.

## 3. Kendali manusia (human-in-the-loop)

1. **Usulan tindakan setelah laporan** (`backend/src/ventra_api/actions.py`). Agen mengusulkan; tidak ada yang
   dijalankan sebelum pengguna menekan **Setujui**:
   - *Kirim ringkasan laporan ke email Anda*: server mengirim email setelah disetujui.
   - *Tanyakan dulu ke penjual*: draf pertanyaan terlihat sebelum disetujui; setelah disetujui pesan disalin dan
     halaman iklan dibuka. **Ventra tidak pernah mengirim pesan ke penjual**: pengguna yang mengirim.
   - *Lihat penawaran lebih murah*: tautan baru dibuka setelah disetujui. **Ventra tidak pernah membeli atau membayar.**

   Setiap keputusan (setujui/tolak) dicatat sebagai event misi dan di log audit admin
   (`mission.action_approved` / `mission.action_rejected`). Satu usulan hanya bisa diputuskan sekali.
2. **Misi berhenti dan bertanya** bila data penting tidak terbaca (status *Menunggu input*), lalu lanjut setelah
   dijawab.
3. **Pengguna bisa membatalkan** misi kapan saja.

## 4. Cara mendemokan

1. Buka beranda, lalu klik *Cek penawaran sekarang* dan tempel tautan Tokopedia/Shopee (atau unggah screenshot).
2. Di layar progres, tunjukkan *Keputusan agen AI* yang muncul satu per satu beserta alasannya.
3. Di laporan, tunjukkan kartu *Usulan tindakan dari agen*: setujui email (cek kotak masuk), setujui pesan ke
   penjual (draf tersalin), tolak satu usulan.
4. Di panel admin, buka *Log aktivitas* dan tunjukkan catatan persetujuan.
5. Tanpa akun: `#/contoh` menampilkan contoh laporan lengkap dengan jejak agen (data ilustrasi).

## 5. Pengujian

`tests/test_agent.py` menguji hal-hal berikut:
- AI yang memilih alat, dan setiap keputusannya tercatat;
- toko yang tidak ada di hasil pencarian dijawab dengan error, tidak dikarang;
- perilaku saat AI gangguan (lanjut dengan urutan tetap);
- mode agen bisa dimatikan;
- pencarian kedua ditolak bila hasil pertama sudah cukup;
- usulan tindakan tidak menjalankan apa pun sebelum disetujui;
- email terkirim tepat sekali dan tercatat di audit;
- usulan yang ditolak tidak dijalankan;
- pengguna lain tidak bisa memutuskan usulan milik orang lain.
