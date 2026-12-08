import Link from "next/link";
import { LegalPage } from "@/components/legal/Legal";

export const metadata = {
  title: "Syarat & Ketentuan",
  description: "Aturan berbelanja di Frosmart: akun, pembayaran transfer bank, pengiriman berpendingin, komplain, dan refund.",
};

const sections = [
  {
    id: "tentang", h: "Tentang Frosmart",
    body: (
      <p>
        Frosmart adalah marketplace frozen food dari dapur UMKM lokal. Produk dibuat oleh dapur mitra. Frosmart menampilkan produk,
        menerima pembayaran, mengatur pengiriman berpendingin, dan menangani komplain. Dengan membuat akun atau berbelanja di
        frosmart.id, kamu menyetujui syarat ini dan <Link href="/privasi" className="text-purple hover:underline">Kebijakan Privasi</Link>.
      </p>
    ),
  },
  {
    id: "akun", h: "Akun",
    body: (
      <ul>
        <li>Gunakan nama dan nomor WhatsApp yang benar dan aktif. Kabar pembayaran dan pengiriman dikirim ke nomor itu.</li>
        <li>Kamu bisa masuk dengan nomor WhatsApp atau email dan kata sandi, atau dengan akun Google.</li>
        <li>Jaga kerahasiaan kata sandimu. Aktivitas di akunmu menjadi tanggung jawabmu.</li>
        <li>Frosmart dapat memblokir akun yang dipakai untuk penipuan, penyalahgunaan, atau pelanggaran syarat ini.</li>
      </ul>
    ),
  },
  {
    id: "produk", h: "Produk dan harga",
    body: (
      <ul>
        <li>Setiap produk dibuat dan dikemas oleh dapur mitra yang namanya tertera di halaman produk. Produk baru tampil setelah diperiksa tim Frosmart.</li>
        <li>Foto produk dapat sedikit berbeda dari aslinya. Berat, komposisi, dan cara penyimpanan mengikuti keterangan di halaman produk.</li>
        <li>Harga dan stok dapat berubah sewaktu-waktu. Yang berlaku adalah harga saat pesanan dibuat.</li>
      </ul>
    ),
  },
  {
    id: "bayar", h: "Pemesanan dan pembayaran",
    body: (
      <ul>
        <li>Pembayaran hanya dengan <b>transfer bank</b> ke rekening Frosmart yang tertera di halaman pembayaran pesananmu. Frosmart tidak pernah meminta transfer ke rekening pribadi atau lewat chat. Kalau ragu, tanyakan ke WhatsApp resmi Frosmart.</li>
        <li>Transfer <b>persis sesuai nominal</b> yang tertera, termasuk 3 digit kode unik, supaya pembayaranmu mudah dicocokkan.</li>
        <li>Unggah bukti transfer di halaman pembayaran. Tim Frosmart memeriksanya secara manual pada jam verifikasi yang tertera.</li>
        <li>Pesanan yang belum dibayar sampai batas waktu di halaman pembayaran dibatalkan otomatis.</li>
        <li>Pesanan dapat kamu batalkan sendiri selama belum mengirim bukti transfer. Setelah itu, hubungi WhatsApp resmi Frosmart.</li>
        <li>Kalau bukti transfer tidak sesuai, kamu akan diminta mengunggah ulang atau melengkapi pembayaran.</li>
      </ul>
    ),
  },
  {
    id: "kirim", h: "Pengiriman",
    body: (
      <ul>
        <li>Pengiriman hanya ke kota yang sudah dijangkau Frosmart. Alamat di kota lain tetap bisa disimpan, tapi belum bisa dipakai checkout.</li>
        <li>Setiap dapur dikirim sebagai satu kiriman, dengan ongkir dan jadwal jemput masing-masing.</li>
        <li>Paket dijemput dari dapur dan diantar oleh mitra logistik berpendingin dengan box pendingin. Suhu dicatat saat serah terima.</li>
        <li>Pastikan alamat dan nomor penerima benar dan ada yang bisa menerima paket. Keterlambatan atau kerusakan akibat alamat salah atau penerima tidak ada di luar tanggung jawab Frosmart.</li>
        <li>Segera simpan produk di freezer setelah diterima.</li>
      </ul>
    ),
  },
  {
    id: "terima", h: "Penerimaan pesanan",
    body: (
      <p>
        Setelah paket sampai, konfirmasi bahwa pesanan sudah diterima di halaman pesanan. Kalau tidak dikonfirmasi, pesanan selesai otomatis
        beberapa hari setelah diterima sesuai ketentuan yang tertera di halaman pesanan.
      </p>
    ),
  },
  {
    id: "komplain", h: "Komplain dan refund",
    body: (
      <ul>
        <li>Kalau produk rusak, mencair, kurang, atau tidak sesuai, laporkan lewat tombol <b>Laporkan masalah</b> di detail pesanan, dalam batas waktu yang tertera di sana.</li>
        <li>Sertakan foto produk dan kemasan serta suhu yang terlihat saat diterima. Laporan tanpa bukti yang cukup dapat ditolak.</li>
        <li>Tim Frosmart memeriksa laporanmu dan memberi keputusan berupa kirim ulang, refund sebagian, refund penuh, atau penolakan beserta alasannya.</li>
        <li>Refund ditransfer manual dari rekening Frosmart ke rekening yang kamu berikan, dan kamu akan dikabari setelah refund selesai.</li>
      </ul>
    ),
  },
  {
    id: "ulasan", h: "Ulasan",
    body: <p>Ulasan harus jujur, berdasarkan pembelian sendiri, dan tidak mengandung SARA, kata kasar, data pribadi orang lain, atau promosi. Frosmart dapat menyembunyikan ulasan yang melanggar.</p>,
  },
  {
    id: "larangan", h: "Larangan",
    body: (
      <ul>
        <li>Mengunggah bukti transfer palsu atau milik orang lain.</li>
        <li>Membuat pesanan fiktif, menyalahgunakan refund, atau mengganggu layanan, misalnya dengan percobaan login berulang atau otomatisasi.</li>
        <li>Menjual kembali produk atas nama Frosmart tanpa izin.</li>
      </ul>
    ),
  },
  {
    id: "tanggung", h: "Batas tanggung jawab",
    body: (
      <p>
        Frosmart bertanggung jawab memproses pesanan dan komplain sesuai syarat ini. Frosmart tidak bertanggung jawab atas kerugian akibat
        produk yang disimpan tidak sesuai petunjuk setelah diterima, keterlambatan akibat keadaan di luar kendali (misalnya bencana,
        gangguan jaringan, atau kebijakan pemerintah), atau transfer ke rekening selain rekening Frosmart di halaman pembayaran.
      </p>
    ),
  },
  {
    id: "hukum", h: "Hukum yang berlaku dan perubahan",
    body: (
      <p>
        Syarat ini tunduk pada hukum Republik Indonesia. Perselisihan diselesaikan secara musyawarah terlebih dahulu.
        Syarat ini dapat diperbarui. Tanggal berlaku di atas akan berubah, dan dengan tetap memakai Frosmart setelahnya, kamu menyetujui versi terbaru.
      </p>
    ),
  },
];

export default function Page() {
  return (
    <LegalPage
      title="Syarat & Ketentuan"
      intro={<p>Baca syarat ini sebelum berbelanja. Syarat ini mengatur penggunaan situs frosmart.id oleh pembeli.</p>}
      sections={sections}
      other={{ href: "/privasi", label: "Kebijakan Privasi" }}
    />
  );
}
