# Daftar layar → rute

Screenshot ada di `reference/screens/`.
- `X.jpg` / `X--state.jpg` = desktop 1440 px.
- `X-M.jpg` / `X-M--state.jpg` = mobile 402 px.
- Setiap state wajib dibangun, entah sebagai state data, query param, atau dialog.

## Web pembeli (`apps/web`)

| Kode | Layar | Rute | Screenshot & state |
|---|---|---|---|
| B1 | Belanja & kategori | `/`, `/kategori/[slug]` | `Belanja`, `Belanja-M--tutup`, `Belanja-M--buka` (bottom sheet filter) |
| B2 | Pencarian | `/cari?q=` | `Cari--saran` (dropdown saat mengetik), `Cari--hasil`, `Cari--kosong` (+ tombol "Minta produk ini" → `POST /product-requests`) |
| B3 | Detail produk | `/p/[slug]` | `Produk--belum`, `Produk--ditambah` (popover/bottom sheet setelah tambah ke keranjang) |
| B4 | Profil dapur | `/dapur/[slug]` | `Dapur`, `Dapur-M` |
| B5 | Masuk / daftar / lupa sandi | `/masuk`, `/daftar`, `/lupa-sandi` | `Masuk--masuk` (dengan konteks "Masuk dulu untuk checkout"), `--daftar`, `--lupa` |
| B6 | Akun | `/akun`, `/akun/alamat`, `/akun/ulasan` | `Akun--profil`, `--alamat` (peringatan kota di luar area), `--ulasan`; mobile `Akun-M--menu` sebagai halaman `/akun` |
| P0 | Keranjang | `/keranjang` | `Keranjang` (grup per dapur, stok habis, sisa sedikit) |
| P1 | Checkout | `/checkout` | `Checkout` (ongkir per kiriman, transfer bank saja) |
| P2 | Instruksi transfer + unggah bukti | `/bayar/[orderNo]` | `Transfer` (rekening dari API, countdown, panduan bukti, FAQ) |
| P3 | Menunggu verifikasi / bukti ditolak | `/bayar/[orderNo]/status` | `Verifikasi--menunggu`, `Verifikasi--ditolak` |
| P4 | Lacak pengiriman | `/pesanan/[orderNo]/lacak` | `Pesanan` (per kiriman: data kurir, resi, timeline, log suhu, 4 foto, "Pesanan diterima" / "Laporkan masalah") |
| P5 | Pesanan saya | `/pesanan?tab=` | `DaftarPesanan` (tab status + cari) |
| P6 | Detail pesanan per status | `/pesanan/[orderNo]` | `StatusPesanan--{bayar, verifikasi, ditolak, diterima, dikemas, dikirim, sampai, selesai, batal}` |
| P7 | Notifikasi | `/notifikasi` | `Notifikasi` (grup hari, filter, preferensi kanal) |
| — | Form komplain | `/pesanan/[orderNo]/lapor` | **belum ada mockup**: lihat `docs/flow.md` §6 |
| S1 | Aktifkan akun dapur | `/penjual/aktivasi/[token]` | `Penjual-Aktivasi` (state: tautan kedaluwarsa/terpakai, akun pembeli yang ditautkan minta sandi lama) |
| S2 | Beranda penjual | `/penjual` | `Penjual-Beranda`, `Penjual-Beranda-M` |
| S3 | Pesanan masuk | `/penjual/pesanan` (+ `/penjual/pesanan/label` untuk cetak) | `Penjual-PesananMasuk`, `Penjual-PesananMasuk-M` (tab: Perlu dikemas, Pre-order, Siap dijemput, Dikirim, Selesai, Ada kendala) |
| S4 | Produk & stok | `/penjual/produk` (+ `/[id]`, `/pengajuan/[id]`) | `Penjual-ProdukStok`, `Penjual-ProdukStok-M` |
| S5 | Ajukan produk baru | `/penjual/produk/baru` | `Penjual-AjukanProduk` |
| S6 | Pencairan & laporan | `/penjual/pencairan` | `Penjual-Pencairan`, `Penjual-Pencairan-M` |
| S7 | Komplain & ulasan | `/penjual/komplain` | `Penjual-Komplain` |
| S8 | Profil dapur | `/penjual/profil` (`/penjual/akun` dialihkan ke sini) | `Penjual-Profil` |
| — | Masuk penjual | `/penjual/masuk`, `/penjual/ganti-sandi` (akun lama bersandi sementara) | tanpa mockup, gaya sama dengan `Penjual-Aktivasi`. Aturan: `docs/flow.md` §8a. Admin: `/produk/pengajuan` (Persetujuan produk), `/keuangan/pencairan` (pengajuan pencairan), kartu "Akun portal penjual" di Dapur mitra. |
| — | Jadi Mitra Penjual | `/mitra` | **belum ada mockup**: manfaat, tahapan bergabung (`docs/flow.md` §8), form pengajuan → `POST /public/kitchen-applications`. Beranda menautkan ke sini lewat CTA kedua di hero dan kartu "Punya usaha frozen food rumahan?" di bawah katalog. |

Header desktop: logo, Belanja, Kategori, Pesanan saya, kolom cari, notifikasi, keranjang (badge), dan avatar → Akun. Footer: WhatsApp 0838-7935-7540.

## Panel admin (`apps/admin`, path `/admin`)

| Kode | Layar | Rute | Screenshot & state |
|---|---|---|---|
| A0 | Login | `/login` | `Admin-Login--normal`, `--salah`, `--terkunci` |
| A1 | Dashboard | `/` | `Admin-Dashboard` |
| A2 | Verifikasi pembayaran | `/verifikasi` | `Admin-Verifikasi--terima`, `--tolak` (form alasan) |
| A3 | Pesanan & pengiriman | `/pesanan` | `Admin-Pesanan` (tab status, filter dapur/tanggal, form kiriman) |
| A7 | Detail pesanan | `/pesanan/[orderNo]` | `Admin-DetailPesanan--tidak`, `--batalkan` (dialog batal + refund) |
| A10 | Komplain & refund | `/komplain`, `/komplain/[id]` | `Admin-Komplain--tinjau`, `--refund`, `--selesai` |
| A4 | Produk | `/produk` | `Admin-Produk` |
| A4b | Tambah/edit produk | `/produk/baru`, `/produk/[id]` | `Admin-ProdukForm--normal`, `--error` |
| A5 | Dapur mitra | `/dapur` | `Admin-Penjual` |
| A5b | Detail pengajuan dapur | `/dapur/pengajuan/[id]` | `Admin-DapurDetail--tidak`, `--tolak` |
| A11 | Pencairan dapur | `/pencairan` | `Admin-Pencairan` |
| A12 | Pembeli & ulasan | `/pembeli`, `/ulasan` | `Admin-Pembeli--pembeli`, `--ulasan` |
| A13 | Ongkir, area & jadwal | `/pengiriman?tab=` | `Admin-Ongkir--ongkir`, `--jadwal`, `--permintaan` |
| A6 | Rekening & aturan pembayaran | `/rekening` | `Admin-Rekening` |
| A8 | Laporan & rekap | `/laporan` | `Admin-Laporan` (+ unduh CSV) |
| A9 | Akun & peran admin | `/akun-admin` | `Admin-Akun` |
| A14 | Pola kondisi | — | `Admin-Kondisi`: 12 pola (kosong, toast, error unggah, konfirmasi, konflik edit, tanpa akses, sesi habis, skeleton). Dipakai di semua halaman. |

**Admin mobile** memakai layout yang sama di layar ≤ 640 px, dengan bottom nav, bukan sidebar:

| Kode | Layar | Rute | Screenshot |
|---|---|---|---|
| AM1 | Beranda | `/` | `Admin-M-Beranda` |
| AM2 | Verifikasi | `/verifikasi`, `/verifikasi/[orderNo]` | `Admin-M-Verifikasi--antrean`, `--detail` |
| AM3 | Update pengiriman | `/pesanan`, `/pesanan/[orderNo]/kiriman/[n]` | `Admin-M-Pesanan--daftar`, `--update` (foto langsung dari kamera: `capture="environment"`) |

Sidebar desktop dikelompokkan: Dashboard, Laporan · OPERASIONAL (Verifikasi, Pesanan, Komplain) · KATALOG & MITRA (Produk, Dapur mitra, Pencairan) · PEMBELI · PENGATURAN (Ongkir, Rekening, Akun admin). Menu disembunyikan sesuai peran.
