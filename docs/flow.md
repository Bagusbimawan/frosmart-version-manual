# Alur & aturan bisnis: versi manual

Ringkasan alur ada di `reference/screens/Main.jpg`.

## 1. Alur utama
1. **Pembeli** memilih produk (Belanja/Cari/Produk/Dapur), lalu menambahkannya ke **Keranjang** (dikelompokkan per dapur).
2. **Checkout**:
   - pembeli wajib login; arahkan ke `/masuk?next=/checkout` dan simpan keranjang;
   - pilih alamat (harus berada di kota yang aktif);
   - ongkir dihitung per kiriman;
   - metode bayar hanya **Transfer bank**.
3. **Buat pesanan**:
   - stok dikunci (`SELECT … FOR UPDATE`) dan ditahan;
   - kode unik dibuat;
   - batas transfer = dibuat + 24 jam (bisa diatur).
4. **Halaman transfer**: menampilkan nominal (3 digit terakhir disorot), rekening aktif dengan tombol salin, hitung mundur, panduan bukti, dan FAQ.
5. **Unggah bukti**: file + bank pengirim + nama pemilik rekening + nominal yang ditransfer. Status berubah jadi **Menunggu verifikasi**.
6. **Admin memverifikasi**:
   - membandingkan tagihan dengan isi bukti dan mencentang "Dana sudah masuk di mutasi";
   - **Terima**: status jadi **Pembayaran diterima**. Pesanan diteruskan ke dapur, dan tombol WA template disiapkan untuk admin.
   - **Tolak** (alasan wajib + catatan): status jadi **Bukti ditolak**. Pembeli unggah ulang, batas waktu **tidak** diperpanjang.
7. **Admin mengatur kiriman** (per shipment):
   - jadwal jemput diambil dari jadwal dapur;
   - status Dikemas → isi no. resi/kode booking, nama dan HP kurir, suhu saat jemput, foto, biaya kurir aktual → **Dikirim**.
8. **Diterima**: pembeli menekan "Pesanan diterima, sesuai", atau admin menandai diterima dan mengisi suhu saat tiba.
9. **Selesai**: otomatis 2 hari setelah *semua* kiriman diterima, kecuali ada komplain terbuka.
10. **Komplain**: bisa diajukan pembeli sampai 2×24 jam setelah diterima. Admin menanggapi maksimal 1×24 jam (refund penuh, refund sebagian, kirim ulang, atau tolak).
11. **Pencairan**: dapur mengajukan pencairan dari saldo yang sudah bisa dicairkan (pesanan Selesai tanpa komplain terbuka). Admin mentransfer manual ke rekening dapur dan mengunggah bukti. Lihat §7.

## 2. Status
**Pembayaran** (`orders.payment_status`):
`menunggu_pembayaran → menunggu_verifikasi → (bukti_ditolak → menunggu_verifikasi)* → dibayar`, dengan cabang `kadaluarsa` (lewat batas) dan `dibatalkan` (oleh pembeli sebelum bayar, atau oleh admin dengan refund).

**Kiriman** (`shipments.status`):
`menunggu_jadwal → dikemas → dikirim → diterima → selesai`, ditambah `bermasalah` (dari komplain) dan `dibatalkan`.

**Status tampilan pesanan** diturunkan dari keduanya. Inilah yang dipakai di tab "Pesanan saya" dan di `StatusPesanan--*`:

| key | Kondisi | Tab |
|---|---|---|
| `bayar` | menunggu_pembayaran | Belum bayar |
| `verifikasi` | menunggu_verifikasi | Dicek admin |
| `ditolak` | bukti_ditolak | Belum bayar |
| `diterima` | dibayar, semua kiriman menunggu_jadwal | Diproses |
| `dikemas` | ada kiriman dikemas, belum ada yang dikirim | Diproses |
| `dikirim` | ≥ 1 kiriman dikirim ("Dikirim · 1 dari 2") | Dikirim |
| `sampai` | semua kiriman diterima, belum selesai | Dikirim |
| `selesai` | semua kiriman selesai | Selesai |
| `batal` | kadaluarsa / dibatalkan | Dibatalkan |

Setiap perubahan status ditulis ke `order_events` (waktu, aktor: sistem/pembeli/admin X, deskripsi). Tabel ini dipakai untuk "Riwayat status" di sisi pembeli dan admin.

## 3. Aturan angka
- **Kode unik**:
  - acak 001–499 dan ditambahkan ke total, contoh Rp255.000 + 137 = **Rp255.137**;
  - total + kode harus **unik di antara pesanan yang belum dibayar** (cek sebelum disimpan, ulangi kalau bentrok);
  - kode unik masuk pendapatan Frosmart;
  - bisa dimatikan di halaman Rekening.
- **Batas transfer**: 24 jam (pilihan 24/12/6) di `settings`.
- **Jam verifikasi**: 08.00–20.00 WIB (teks info, bukan pemblokir).
- **Ongkir**:
  - per kiriman = tarif `shipping_rates` (kota asal dapur → kota tujuan) untuk berat kirim ≤ 3 kg, + Rp5.000 per kg berikutnya (semua angka di settings);
  - kota dengan lama antar > batas maksimal (3 jam) otomatis nonaktif.
- **Alamat pembeli se-Indonesia** (keputusan pemilik 8 Des 2026):
  - pilihan kota di alamat berisi semua 514 kabupaten/kota, dikelompokkan per provinsi dan bisa dicari;
  - alamat di kota mana pun boleh disimpan;
  - checkout hanya ke kota yang ditambahkan admin ke area layanan (Ongkir & area › Tambah kota) dan punya tarif dari kota asal dapur. Selain itu, alamat ditandai "Belum terjangkau".
- **Ice gel**: 3 pak kalau lama antar > 2 jam, selain itu 2 pak (info untuk admin).
- **Suhu**:
  - ≤ −15 °C dianggap aman;
  - di atas −15 °C diberi tanda merah di admin, dan pembeli melihat nilainya apa adanya;
  - format `−19,2 °C` (minus Unicode, koma desimal).
- **Stok**: dikurangi saat pesanan dibuat dan dikembalikan saat kadaluarsa/batal. Maksimal per pesanan diatur per produk.
- **Rupiah**: `Rp255.137` (titik ribuan, tanpa desimal). **Tanggal**: `24 Nov 2026, 14.12 WIB`.

## 4. Peran admin

| Akses | Pemilik | Operasional | Katalog |
|---|---|---|---|
| Dashboard & laporan | ✓ | ✓ | ✓ |
| Verifikasi/tolak pembayaran | ✓ | ✓ | – |
| Atur kurir, resi, suhu, foto | ✓ | ✓ | – |
| Batalkan pesanan & refund | ✓ | ✓ | – |
| Komplain | ✓ | ✓ | – |
| Pembeli & moderasi ulasan | ✓ | ✓ | – |
| Produk & stok | ✓ | – | ✓ |
| Dapur mitra & pengajuan | ✓ | – | ✓ |
| Pencairan dapur | ✓ | – | – |
| Ongkir, area & jadwal | ✓ | – | – |
| Rekening & aturan pembayaran | ✓ | – | – |
| Akun admin | ✓ | – | – |
| Unduh CSV | ✓ | ✓ | – |

Halaman tanpa akses menampilkan state "Tidak punya akses" (`Admin-Kondisi.jpg` #10), dan API mengembalikan 403.

## 5. WhatsApp manual (`wa.me`)
- Template disimpan di `settings.wa_templates` dan bisa diedit di halaman Rekening. Placeholder: `{nama} {no_pesanan} {nominal} {batas_waktu} {alasan} {resi} {kurir} {hp_kurir} {eta} {link_pesanan}`.
- `WaButton` membuat `https://wa.me/62xxxx?text=<encodeURIComponent(teks)>` dengan nomor pembeli atau PIC dapur. Admin bisa mengedit teks sebelum dibuka.
- Setiap klik dicatat di `wa_logs` (siapa, kapan, template), dengan label **"WA dibuka"**. Jangan menulis "terkirim", karena sistem tidak tahu apakah pesan benar-benar dikirim.
- Template minimal: pembayaran diterima, bukti ditolak, pengingat bayar, info resi/dikirim, refund selesai, pesanan dibatalkan, pencairan dapur, penolakan pengajuan dapur.
- **Notifikasi in-app** untuk pembeli (`notifications`) dibuat otomatis dari `order_events`.

## 5a. Notifikasi otomatis (email + WhatsApp)
Keputusan pemilik 30 Nov 2026. Tombol WA manual di atas tetap ada.
- **Sumber:** setiap baris `notifications` dengan jenis `pesanan`, `pembayaran`, atau `pengiriman` masuk antrean `notification_deliveries` lewat trigger DB, satu baris per kanal (`email`, `wa`). Isi pesan sama dengan notifikasi in-app: judul, isi, dan tautan detail pesanan.
- **Pengirim:** worker (`internal/notify`) memproses antrean tiap 10 detik.
  - Email lewat SMTP (`SMTP_*`).
  - WhatsApp lewat sesi WhatsApp Web yang ditautkan dengan scan QR di panel admin. Sesi disimpan di tabel `whatsmeow_*`, dengan RLS aktif.
  - **Hanya satu worker** yang boleh berjalan, karena sesi WA tidak bisa dipakai dua proses.
- **Saklar:** `settings.auto_notify` `{email, wa}`, keduanya mati secara bawaan. Diubah Pemilik di Pengaturan › Notifikasi otomatis (izin `bank_settings`). Setiap perubahan saklar dan setiap tautkan/putuskan nomor tercatat di log aktivitas. Menyalakan saklar selalu lewat dialog konfirmasi.
- **Preferensi pembeli** (`users.notif_prefs`):
  - Email dikirim kalau `email` aktif (bawaan aktif) dan akun punya email.
  - WA untuk jenis `pembayaran` dan `pengiriman` selalu dikirim, sesuai copy "selalu dikirim lewat WhatsApp". Jenis lainnya mengikuti saklar `whatsapp` pembeli.
- **Status kiriman:** `antre` → `terkirim` | `gagal` | `dilewati` (beserta alasannya). Kalau WA belum terhubung, pesan menunggu dan dicoba tiap menit. Antrean yang lebih tua dari 6 jam tidak dikirim, supaya pembeli tidak menerima kabar basi. Email dicoba ulang maksimal 5 kali.
- **Risiko WhatsApp Web:** ini bukan API resmi WhatsApp Business, jadi nomor bisa dibatasi atau diblokir. Pesan dikirim berjeda ±4–6 detik. Disarankan memakai nomor khusus notifikasi. Kalau pengirimnya bukan nomor resmi, pesan menyebut WA resmi 0838-7935-7540 untuk pertanyaan.

## 6. Komplain & refund
- Form komplain pembeli dibuka dari tombol "Laporkan masalah" di detail pesanan:
  - kategori;
  - pesan;
  - 1–3 foto;
  - suhu yang dilihat pembeli (opsional);
  - produk terdampak.
- Belum ada mockup khusus untuk form ini. Buat sederhana dengan gaya yang sama, lalu tunjukkan ke pemilik.
- Keputusan admin:
  - jenis keputusan;
  - **penanggung** (mitra logistik/klaim, dapur, atau Frosmart);
  - kategori penyebab;
  - pesan WA.
- Refund ditransfer manual dari rekening Frosmart ke rekening pembeli. Admin mengunggah bukti dan mencentang "mutasi keluar sudah dicek".
- Kalau penanggungnya **dapur**, nominal refund mengurangi pencairan dapur pada periode itu.

## 7. Pencairan dapur
- **Kerja sama memakai harga distributor** (keputusan pemilik, 9 Des 2026, menggantikan skema bagi hasil). Frosmart membeli dari dapur dengan **harga distributor** per produk yang disepakati, lalu menjual dengan **harga jual** yang ditetapkan Frosmart. Selisihnya adalah margin Frosmart.
- Harga distributor diisi per produk (Admin › Produk, atau diajukan dapur lewat portal dan disetujui admin). Wajib diisi sebelum produk tayang dan tidak boleh melebihi harga jual. Harga distributor tidak pernah tampil ke pembeli. Selama belum diisi, tampilkan placeholder `[HARGA DISTRIBUTOR]`.
- Harga distributor di-snapshot per item saat pesanan dibuat (`order_items.unit_cost`). Perubahan harga setelahnya tidak mengubah pesanan lama. Item tanpa harga distributor tidak masuk saldo; admin membayarnya manual.
- **Pencairan lewat pengajuan dapur** (keputusan pemilik, 9 Des 2026, menggantikan periode mingguan):
  - **Bisa dicairkan** = Σ(jumlah × harga distributor) kiriman **Selesai** tanpa komplain terbuka − refund yang ditanggung dapur − pencairan mingguan lama yang sudah dibayar − pengajuan yang sedang diajukan/sudah dibayar.
  - **Tertahan** = nilai harga distributor kiriman yang sudah dibayar pembeli tapi belum Selesai (dikemas, dikirim, diterima, ada komplain).
  - **Sedang diproses** = pengajuan berstatus Diajukan.
  - Dapur menekan **Ajukan pencairan** kapan saja. Minimal **Rp100.000**, hanya **satu pengajuan aktif** dalam satu waktu, nominal = seluruh saldo bisa dicairkan. Nomor `PNC-0001`.
  - Admin (izin `payouts`) memproses maksimal **1×24 jam kerja**: transfer manual ke rekening terdaftar dapur, unggah bukti, centang "mutasi keluar sudah dicek", lalu tombol WA ke PIC. Status: **Diajukan → Dibayar** (atau **Ditolak** dengan alasan; saldo kembali).
  - Transfer hanya ke rekening terdaftar di data kemitraan. Ganti rekening hanya lewat admin.
- Riwayat pencairan mingguan lama (`payouts`) tetap bisa dilihat admin dan dihitung sebagai sudah dibayar.

## 8. Pengajuan dapur
- Sumber data: form di web pembeli `/mitra` (Jadi Mitra Penjual) → `POST /public/kitchen-applications` (rate limited), masuk ke Admin › Dapur mitra › Pengajuan. Landing lama menyimpan ke Google Sheets; tanyakan ke pemilik apakah form landing lama ditutup atau diarahkan ke `/mitra`.
- Tahapan: Pengajuan → Dihubungi → Cek dapur → Uji kirim → Aktif (atau Ditolak), dengan checklist onboarding 7 item seperti di `Admin-DapurDetail--tidak.jpg`.

## 8a. Portal penjual (`/penjual`)
Keputusan pemilik (8 Des 2026): dapur mitra punya portal sendiri di web pembeli, `frosmart.id/penjual`, login & cookie terpisah dari pembeli (`fmk_*`). Tampilan mengikuti `reference/screens/Penjual-*.jpg` (keputusan 9 Des 2026). Desktop: sidebar Beranda, Pesanan masuk, Produk & stok, Pencairan & laporan, Komplain & ulasan, Profil dapur, tombol **Chat admin Frosmart**. HP: nav bawah **Beranda, Pesanan, Stok, Uang**.
- **Akun lewat tautan undangan** (keputusan 9 Des 2026, menggantikan sandi sementara): admin membuat akun di Dapur mitra › Akun portal penjual (nama, nomor WA, email opsional). Sistem membuat **tautan sekali pakai berlaku 7 hari** (`/penjual/aktivasi/<token>`), dikirim admin lewat tombol WA. Dapur membuka tautan, membuat kata sandi (min. 8 karakter), mencentang "sudah membaca perjanjian kerja sama", lalu langsung masuk. Lupa sandi: admin membuat tautan atur ulang (berlaku 24 jam). Kalau nomor sudah punya akun pembeli, tautan meminta sandi akun itu (sandi tidak diganti). Akun lama yang masih memakai sandi sementara tetap wajib ganti sandi saat masuk.
- **Terima pesanan & tutup sementara**: sakelar **Terima pesanan** (mati = produk dapur tampil "Dapur sedang tidak menerima pesanan" dan tidak bisa dibeli). **Tutup sementara** dengan tanggal mulai–sampai dan alasan (untuk admin); selama rentang itu produk tampil "Dapur libur sampai …". Pesanan yang sudah dibayar tetap harus dikirim.
- **Pesanan masuk**: hanya kiriman yang pembayarannya sudah diverifikasi admin (nama depan & kota pembeli saja, tanpa alamat/HP). Tab: Perlu dikemas, Pre-order, Siap dijemput, Dikirim, Selesai, Ada kendala. **Checklist kemas** (beku keras ≤ −18 °C, masuk box berpendingin + ice gel, box disegel & label ditempel, foto paket tersegel diunggah) dan foto paket tersegel **wajib** sebelum **Tandai siap dijemput**; suhu freezer opsional. **Cetak label** per kiriman atau semua. **Ada kendala** (produk kurang/habis, dll.) dicatat dan tampil di admin; dapur dilarang mengganti produk tanpa persetujuan admin. Kurir tetap dipesan admin.
- **Produk & stok**: dapur mengubah **stok siap kirim** dan **pengaturan pre-order** langsung (tersimpan otomatis, tercatat di Riwayat perubahan). Produk baru dan perubahan isi (nama, harga distributor, foto, deskripsi, PIRT, dll.) masuk ke **Persetujuan produk** di admin; admin menentukan harga jual lalu produk tayang. **Ingatkan lewat WA** kalau stok di bawah batas yang diatur dapur.
- **Pre-order** (keputusan 9 Des 2026): per produk, aktif hanya saat **stok 0**. Pengaturan: lama produksi (1–14 hari, dihitung sejak pembayaran terverifikasi), kuota pre-order per minggu (Senin–Minggu, opsional), maks. per pesanan. Pembeli melihat "Stok habis · Pre-order, siap dikirim ±N hari setelah bayar" dan membayar penuh. Pre-order tidak mengurangi stok. Kiriman berisi pre-order punya status produksi **Menunggu produksi → Sedang diproduksi → Selesai produksi** dengan target "siap paling lambat" = tanggal bayar + lama produksi terlama; setelah selesai produksi kiriman masuk ke Perlu dikemas. Admin bisa mengubah atau mematikan pengaturan pre-order.
- **Pencairan & laporan**: saldo (Bisa dicairkan, Tertahan, Sedang diproses), **Ajukan pencairan** (§7), mutasi saldo (unduh CSV), riwayat pengajuan dengan bukti, pak terjual per hari (7 hari), terlaris minggu ini. Nilai selalu harga distributor; harga jual dan margin Frosmart tidak ditampilkan. Rekening hanya tampil 4 digit terakhir.
- **Komplain & ulasan**: dapur hanya melihat komplain tentang kiriman dapurnya; keputusan refund tetap di admin. Admin bisa **meminta kronologi dari dapur** (catatan + batas tanggapan); dapur mengirim **tanggapan** (hanya dibaca admin) dengan maks. 3 foto. Tab Ulasan menampilkan ulasan tayang untuk produk dapur.
- **Profil dapur**: cerita dapur & foto sampul diajukan dapur dan tayang setelah dicek admin. Data kemitraan (PIC, alamat pickup, PIRT, halal, rekening) hanya diubah admin. **Jadwal jemput** diatur bersama admin (tombol Ajukan perubahan membuka WA). **Notifikasi WhatsApp** ke nomor PIC: pesanan baru dibayar, stok menipis, pencairan dibayar, ringkasan ulasan harian (ikut saklar WA otomatis di §5a). Keamanan: ganti kata sandi, keluar dari semua perangkat.
- **Kabar dari admin** (beranda HP): pencairan dibayar, produk disetujui/ditolak, permintaan kronologi komplain.

## 9. Yang harus ditanyakan ke pemilik sebelum rilis
1. Rekening bank asli (diisi sendiri lewat panel, **jangan** minta dikirim lewat chat atau repo).
2. ~~Skema bagi hasil per dapur.~~ Diputuskan: harga distributor per produk (9 Des 2026).
3. Tarif ongkir dan area asli.
4. Domain (`frosmart.…`; panel admin di `frosmart.…/admin`).
5. Bentuk form komplain pembeli.
6. Apakah form kemitraan landing dipindah ke API.
7. Apakah "Beli sekarang" langsung ke checkout tanpa melewati keranjang.
