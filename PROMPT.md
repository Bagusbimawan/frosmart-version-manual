Kamu adalah senior fullstack engineer (Next.js + Go). Bangun **Frosmart versi manual** dalam satu monorepo baru:
- web pembeli (`apps/web`);
- panel admin terpisah (`apps/admin`);
- API Go + PostgreSQL (`apps/api`);
- komponen bersama (`packages/ui`).

Pembayaran memakai transfer bank yang diverifikasi admin, pengiriman diatur admin secara manual, dan WhatsApp lewat tombol `wa.me`.

Baca dulu, berurutan:
1. `CLAUDE.md`: konteks, aturan wajib, gaya visual, stack, definisi selesai.
2. `docs/flow.md`: status, aturan bisnis, peran admin, WA manual, komplain, pencairan. **Sumber kebenaran logika.**
3. `docs/screens.md`: semua layar, rute, dan state.
4. `reference/screens/`: screenshot setiap layar dan state (`-M` = mobile). Ini acuan layout, isi, dan gaya.
5. `docs/api.md` dan `docs/deploy-vps.md`.

Sebelum menulis kode, buat **rencana singkat**:
- struktur folder;
- daftar komponen di `packages/ui`;
- urutan migrasi DB;
- diagram status pesanan dan kiriman;
- daftar pertanyaan dari `docs/flow.md` §9 yang perlu kujawab sekarang.

Tunggu jawabanku dulu.

Kerjakan per tahap. **Berhenti dan tunjukkan hasilnya setelah tiap tahap** (screenshot desktop + mobile untuk layar baru):

**Tahap 1: Fondasi**
- Monorepo (pnpm workspace + Go module).
- docker-compose dev: postgres, redis, minio + bucket otomatis.
- Go:
  - clean architecture, semua migrasi, seed data contoh;
  - interface `ObjectStorage` (S3, presigned PUT/GET) dan endpoint upload;
  - activity log, health check.
- `packages/ui`: token Tailwind, font, logo, komponen dasar (Button, Chip, Tabs, Segmented, Dialog, BottomSheet, Toast, Price, Rating, Skeleton, Empty, PlaceholderChip, TempLogSlip, DashedTimeline, StatusStepper, WaButton).

**Tahap 2: Toko pembeli**
- B1 Belanja + kategori + filter.
- B2 Cari (saran, hasil, kosong + minta produk).
- B3 Detail produk + popover keranjang.
- B4 Profil dapur.
- B5 Auth pembeli.
- B6 Akun (profil, alamat + validasi area, ulasan).
- Layout: header, tab bar mobile, footer.

**Tahap 3: Keranjang sampai bayar**
- P0 Keranjang (gabung keranjang tamu saat login).
- P1 Checkout (ongkir per kiriman, kunci stok, kode unik unik).
- P2 Transfer + unggah bukti (presigned).
- P3 Status verifikasi (menunggu/ditolak).
- Job kadaluarsa yang mengembalikan stok.
- Tes Playwright sampai bukti terkirim.

**Tahap 4: Fondasi admin + verifikasi**
- `apps/admin`: login (normal/salah/terkunci), sesi, peran + cek izin di API, sidebar berkelompok, bottom nav mobile.
- A1 Dashboard.
- A2 Verifikasi (terima/tolak + konfirmasi + WA template).
- AM1 dan AM2 versi mobile.
- Pola kondisi dari `Admin-Kondisi.jpg`.

**Tahap 5: Pengiriman & pesanan**
- A3 Pesanan & pengiriman.
- A7 Detail pesanan (+ batal & refund).
- AM3 Update kiriman mobile (foto dari kamera, suhu, resi).
- Sisi pembeli: P5 Pesanan saya, P6 Detail per status (9 state), P4 Lacak, P7 Notifikasi.
- Konfirmasi diterima dan job selesai otomatis.

**Tahap 6: Komplain, pembeli, ulasan**
- Form komplain pembeli.
- A10 Komplain & refund (tinjau/refund/selesai).
- A12 Pembeli & moderasi ulasan.
- Ulasan dari sisi pembeli.

**Tahap 7: Data master**
- A4/A4b Produk + form (validasi, pratinjau, status).
- A5/A5b Dapur + pengajuan (checklist, tolak).
- A6 Rekening & aturan + editor template WA.
- A13 Ongkir, area, jadwal, libur, permintaan produk.

**Tahap 8: Uang, laporan, rapi-rapi**
- A11 Pencairan.
- A8 Laporan + CSV.
- A9 Akun admin (undangan, peran, keamanan, log aktivitas).
- Tes:
  - Go (repository + handler + izin per peran);
  - Vitest;
  - Playwright alur lengkap: beli → bukti → admin terima → kirim → diterima → selesai, plus satu alur komplain + refund.
- Kualitas: Lighthouse mobile ≥ 90, cek aksesibilitas.
- `README.md`: setup lokal, akun demo, env.
- Deploy sesuai `docs/deploy-vps.md`.

Aturan:
- **Jangan menyebut nama mitra logistik/kurir atau payment gateway mana pun.** Pakai istilah "mitra logistik berpendingin".
- Rekening, nomor PIRT/halal, dan harga distributor tidak di-hardcode. Pakai placeholder sampai diisi lewat panel.
- Layout, isi, dan gaya ikuti screenshot. Data contoh masuk seed.
- WA hanya membuka `wa.me` dengan teks template, dicatat sebagai "WA dibuka". Tidak ada pengiriman otomatis.
- Kalau ada yang ambigu, tanya aku, jangan menebak.
- Commit kecil per fitur dengan pesan yang jelas. Jangan commit `.env*`.
