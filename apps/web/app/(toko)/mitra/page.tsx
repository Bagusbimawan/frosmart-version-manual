import Image from "next/image";
import { FROSMART_WA, phoneDisplay } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { ApplyForm } from "@/components/mitra/ApplyForm";
import { apiGet } from "@/lib/api-server";
import type { Home } from "@/lib/types";

export const metadata = {
  title: "Jadi Mitra Penjual",
  description: "Jual frozen food buatan dapurmu di Frosmart, marketplace frozen food UMKM lokal di Jabodetabek.",
};

/** Proses sesuai docs/flow.md §7–8 (tahapan pengajuan, pencairan mingguan). Kerja sama memakai harga distributor. */
const BENEFITS = [
  { t: "Tampil di marketplace", d: "Produkmu tampil di Frosmart bersama dapur UMKM lain, lengkap dengan halaman dapurmu sendiri." },
  { t: "Pembayaran diurus", d: "Pembeli membayar ke Frosmart dan tim kami yang mengecek transfernya. Kamu fokus produksi." },
  { t: "Dijemput berpendingin", d: "Tim Frosmart memesan kurir berpendingin untuk menjemput pesanan di dapurmu sesuai jadwal." },
  { t: "Pencairan mingguan", d: "Frosmart membeli produkmu dengan harga distributor yang disepakati. Pesanan yang selesai dibayar setiap minggu ke rekening dapur." },
];
const STEPS = ["Kirim pengajuan", "Dihubungi tim Frosmart", "Cek dapur", "Uji kirim", "Mulai berjualan"];

export default async function MitraPage() {
  const home = await apiGet<Home>("/catalog/home").catch(() => null);
  const categories = home?.categories.map((c) => c.name) ?? [];
  return (
    <>
      <MobileBackHeader title="Jadi Mitra Penjual" />
      <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-8 min-[1328px]:px-0">
        <section aria-labelledby="mitra-h" className="overflow-hidden rounded-[18px] bg-purple-dark text-white sm:grid sm:grid-cols-[1.35fr_1fr]">
          <div className="relative h-[140px] sm:order-2 sm:h-auto sm:min-h-[260px]">
            <Image src="/img/head-siapa.jpg" alt="Aneka dimsum buatan dapur rumahan" fill priority sizes="(min-width: 640px) 40vw, 100vw" className="object-cover" />
          </div>
          <div className="flex flex-col justify-center px-5 py-5 sm:order-1 sm:px-9 sm:py-10">
            <p className="label-mono text-yellow">Untuk UMKM frozen food</p>
            <h1 id="mitra-h" className="font-heading mt-2 text-[28px] leading-[1.04] sm:text-[40px]">Jual frozen food buatanmu di Frosmart</h1>
            <p className="mt-3 max-w-[500px] text-[15px] leading-relaxed text-white/85">
              Bergabung sebagai dapur mitra dan jangkau pembeli di Jabodetabek. Kamu memasak, tim Frosmart membantu penjualan, pembayaran, dan pengiriman berpendingin.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
              <a href="#ajukan" className="inline-flex h-12 w-fit items-center rounded-xl bg-yellow px-6 text-[15px] font-bold text-ink hover:brightness-95">Ajukan jadi mitra</a>
              <a href="/penjual/masuk" className="text-[14.5px] font-bold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">Sudah jadi mitra? Masuk portal penjual</a>
            </div>
          </div>
        </section>

        <section aria-labelledby="untung-h" className="mt-8 sm:mt-10">
          <h2 id="untung-h" className="font-heading text-[24px] sm:text-[30px]">Yang kamu dapat</h2>
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {BENEFITS.map((b) => (
              <li key={b.t} className="rounded-2xl border border-line bg-white p-4">
                <p className="font-bold">{b.t}</p>
                <p className="mt-1 text-sm leading-snug text-muted">{b.d}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="alur-h" className="mt-8 sm:mt-10">
          <h2 id="alur-h" className="font-heading text-[24px] sm:text-[30px]">Cara bergabung</h2>
          <ol className="mt-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-3 rounded-2xl bg-ice px-4 py-3 text-ice-ink">
                <span className="font-mono text-lg font-semibold">{String(i + 1).padStart(2, "0")}</span>
                <span className="font-bold">{s}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 max-w-[760px] text-sm text-muted">Skema kerja sama dan jadwal jemput dijelaskan langsung oleh tim Frosmart saat menghubungimu.</p>
        </section>

        <section id="ajukan" aria-labelledby="ajukan-h" className="mt-8 grid scroll-mt-20 grid-cols-1 gap-6 sm:mt-10 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <h2 id="ajukan-h" className="font-heading text-[24px] sm:text-[30px]">Form pengajuan</h2>
            <p className="mt-2 text-[15px] text-muted">Isi data usahamu. Bidang bertanda opsional boleh dikosongkan.</p>
            <p className="mt-4 text-[15px]">
              Ada pertanyaan dulu?{" "}
              <a href={`https://wa.me/${FROSMART_WA}?text=${encodeURIComponent("Halo Frosmart, saya ingin tanya soal jadi mitra penjual.")}`} target="_blank" rel="noopener noreferrer" className="font-bold text-purple hover:underline">
                Chat WhatsApp {phoneDisplay(FROSMART_WA)}
              </a>
            </p>
          </div>
          <ApplyForm categories={categories} />
        </section>
      </div>
    </>
  );
}
