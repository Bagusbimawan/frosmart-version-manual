import Link from "next/link";
import { LegalPage } from "@/components/legal/Legal";

export const metadata = {
  title: "Kebijakan Privasi",
  description: "Data apa yang dikumpulkan Frosmart, untuk apa dipakai, dengan siapa dibagikan, dan hak-hakmu atas data pribadimu.",
};

const sections = [
  {
    id: "data", h: "Data yang kami kumpulkan",
    body: (
      <>
        <p>Kami hanya mengumpulkan data yang diperlukan untuk menjalankan pesananmu:</p>
        <ul>
          <li><b>Data akun:</b> nama, nomor WhatsApp, email (kalau diisi), dan kata sandi. Kata sandi disimpan dalam bentuk hash, jadi tim Frosmart pun tidak bisa melihatnya.</li>
          <li><b>Masuk dengan Google:</b> nama, alamat email, dan ID akun Google-mu (rincian di bagian berikutnya). Kami tidak mengakses kontak, Gmail, Drive, atau data Google lainnya, dan tidak pernah menerima kata sandi Google-mu.</li>
          <li><b>Alamat pengiriman:</b> label alamat, nama dan nomor HP penerima, kota/kabupaten, kode pos, alamat lengkap, dan catatan untuk kurir.</li>
          <li><b>Data pesanan dan pembayaran:</b> produk yang dibeli, nominal, foto bukti transfer yang kamu unggah, serta rekening tujuan refund kalau kamu mengisinya.</li>
          <li><b>Komplain dan ulasan:</b> pesan, foto, dan suhu produk yang kamu laporkan, serta ulasan dan rating yang kamu tulis.</li>
          <li><b>Data teknis:</b> alamat IP dan cookie sesi login, dipakai untuk keamanan (misalnya membatasi percobaan login) dan agar kamu tetap masuk.</li>
          <li><b>Pencarian dan permintaan produk:</b> kata kunci yang kamu cari dan produk yang kamu minta, untuk mengetahui produk apa yang dibutuhkan pembeli.</li>
        </ul>
      </>
    ),
  },
  {
    id: "google", h: "Data dari akun Google",
    body: (
      <>
        <p>Kalau kamu memilih <b>Masuk dengan Google</b>, Frosmart meminta izin akses dasar (openid, email, dan profil) dan hanya menerima:</p>
        <ul>
          <li>nama yang tertera di akun Google-mu;</li>
          <li>alamat email Google beserta status verifikasinya;</li>
          <li>ID unik akun Google, dipakai untuk mengenali akunmu saat masuk berikutnya.</li>
        </ul>
        <p>
          Data ini hanya dipakai untuk membuat akun Frosmart dan memasukkanmu ke akun itu, mengisi nama dan email di profilmu, serta
          mengirim kabar pesanan ke email tersebut. Data dari Google tidak dijual, tidak dipakai untuk iklan, dan tidak dibagikan ke pihak
          lain kecuali penyedia infrastruktur yang memproses data atas nama Frosmart. Penggunaan dan pemindahan informasi yang diterima dari
          Google API mematuhi <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" className="text-purple hover:underline">Google API Services User Data Policy</a>,
          termasuk ketentuan Limited Use.
        </p>
        <p>
          Kamu bisa mencabut akses Frosmart kapan saja di <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer" className="text-purple hover:underline">pengaturan akun Google</a>.
          Untuk menghapus data yang sudah tersimpan di Frosmart, hapus akunmu dari halaman Akun atau hubungi WhatsApp resmi Frosmart.
        </p>
      </>
    ),
  },
  {
    id: "pakai", h: "Untuk apa data dipakai",
    body: (
      <ul>
        <li>Membuat dan memproses pesanan, mencocokkan bukti transfer dengan mutasi rekening, dan mengatur pengiriman.</li>
        <li>Mengirim kabar pesanan lewat notifikasi di aplikasi, WhatsApp, dan email.</li>
        <li>Menangani komplain, refund, dan pertanyaanmu.</li>
        <li>Menjaga keamanan akun dan mencegah penipuan atau penyalahgunaan.</li>
        <li>Memperbaiki layanan, misalnya menambah produk yang sering dicari.</li>
      </ul>
    ),
  },
  {
    id: "bagi", h: "Dengan siapa data dibagikan",
    body: (
      <>
        <p>Kami <b>tidak menjual</b> data pribadimu. Data hanya dibagikan sejauh diperlukan untuk menyelesaikan pesanan:</p>
        <ul>
          <li><b>Dapur mitra</b> hanya melihat isi pesanan serta nama depan dan kota pembeli, tidak melihat nomor HP atau alamat lengkapmu.</li>
          <li><b>Mitra logistik berpendingin</b> menerima nama dan nomor HP penerima, alamat, serta catatan kurir supaya paket bisa diantar.</li>
          <li><b>Penyedia infrastruktur</b> (server, penyimpanan file, dan pengiriman email) yang memproses data atas nama Frosmart.</li>
          <li><b>Pihak berwenang</b>, kalau diwajibkan oleh hukum yang berlaku.</li>
        </ul>
      </>
    ),
  },
  {
    id: "cookie", h: "Cookie dan penyimpanan di perangkat",
    body: (
      <p>
        Kami memakai cookie yang diperlukan agar kamu tetap masuk ke akunmu. Isi keranjang tamu disimpan di browsermu sampai kamu masuk.
        Kami tidak memakai cookie iklan atau pelacak pihak ketiga.
      </p>
    ),
  },
  {
    id: "aman", h: "Keamanan data",
    body: (
      <ul>
        <li>Semua koneksi ke Frosmart memakai HTTPS.</li>
        <li>Foto bukti transfer disimpan di penyimpanan privat dan hanya bisa dibuka oleh pemilik pesanan dan admin Frosmart.</li>
        <li>Akses admin dibatasi menurut peran, dan setiap perubahan data oleh admin dicatat.</li>
      </ul>
    ),
  },
  {
    id: "simpan", h: "Berapa lama data disimpan",
    body: (
      <p>
        Data akun disimpan selama akunmu aktif. Saat kamu menghapus akun, nama, nomor WhatsApp, email, dan rekening refund dihapus dari akun.
        Riwayat transaksi tetap disimpan tanpa identitasmu karena diperlukan untuk pembukuan dan kewajiban hukum.
      </p>
    ),
  },
  {
    id: "hak", h: "Hak kamu",
    body: (
      <>
        <p>Sesuai Undang-Undang Nomor 27 Tahun 2022 tentang Pelindungan Data Pribadi, kamu berhak:</p>
        <ul>
          <li>melihat dan memperbaiki data pribadimu di <Link href="/akun/profil" className="text-purple hover:underline">Akun › Profil</Link> dan <Link href="/akun/alamat" className="text-purple hover:underline">Buku alamat</Link>;</li>
          <li>mengatur kabar yang kamu terima di pengaturan notifikasi akun;</li>
          <li>menghapus akun dari halaman Akun, setelah tidak ada pesanan yang masih berjalan;</li>
          <li>meminta salinan data atau mengajukan keberatan atas pemrosesan data lewat WhatsApp resmi Frosmart.</li>
        </ul>
      </>
    ),
  },
  {
    id: "anak", h: "Pengguna di bawah umur",
    body: <p>Frosmart ditujukan untuk pengguna berusia 18 tahun ke atas. Pengguna di bawah 18 tahun sebaiknya berbelanja dengan izin dan pendampingan orang tua atau wali.</p>,
  },
  {
    id: "ubah", h: "Perubahan kebijakan",
    body: <p>Kebijakan ini dapat diperbarui. Tanggal berlaku di atas akan berubah, dan untuk perubahan penting kami akan memberi tahu lewat notifikasi atau WhatsApp.</p>,
  },
];

export default function Page() {
  return (
    <LegalPage
      title="Kebijakan Privasi"
      intro={<p>Kebijakan ini menjelaskan bagaimana Frosmart, marketplace frozen food dari UMKM lokal, mengumpulkan, memakai, membagikan, dan melindungi data pribadimu saat kamu memakai situs frosmart.id.</p>}
      sections={sections}
      other={{ href: "/syarat", label: "Syarat & Ketentuan" }}
    />
  );
}
