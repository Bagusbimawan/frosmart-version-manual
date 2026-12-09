import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Chip, FROSMART_WA, phoneDisplay, waLink } from "@frosmart/ui";
import { SellerTitle } from "@/components/seller/Shell";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Beranda" };

const STATUS: Record<string, [string, "success" | "ice" | "neutral"]> = {
  aktif: ["Aktif berjualan", "success"], uji_kirim: ["Tahap uji kirim", "ice"], nonaktif: ["Nonaktif", "neutral"],
};

export default async function SellerHome() {
  const me = (await getSellerMe())!;
  const s = me.summary!;
  const [statusLabel, tone] = STATUS[me.kitchen.status] ?? ["", "neutral"];
  const cards = [
    { n: s.to_prepare, t: "Perlu disiapkan", d: "Pesanan sudah dibayar, belum ditandai siap dijemput.", href: "/penjual/pesanan", strong: s.to_prepare > 0 },
    { n: s.ready, t: "Siap dijemput", d: "Menunggu kurir berpendingin datang ke dapur.", href: "/penjual/pesanan" },
    { n: s.on_the_way, t: "Dalam pengiriman", d: "Sudah dijemput, menuju pembeli.", href: "/penjual/pesanan?tab=dikirim" },
    { n: s.live_products, t: "Produk tayang", d: s.low_stock ? `${s.low_stock} produk stoknya tinggal ≤ 5.` : "Stok semua produk aman.", href: "/penjual/produk", warn: s.low_stock > 0 },
    { n: s.pending_submissions, t: "Menunggu persetujuan", d: s.rejected_recent ? `${s.rejected_recent} pengajuan ditolak 14 hari terakhir — cek alasannya.` : "Produk baru/perubahan yang sedang ditinjau admin.", href: "/penjual/produk", warn: s.rejected_recent > 0 },
  ];
  return (
    <>
      <SellerTitle title={`Halo, ${me.member.name.split(" ")[0]}`} sub={<span className="inline-flex flex-wrap items-center gap-2">{me.kitchen.name} · {me.kitchen.city} <Chip tone={tone}>{statusLabel}</Chip></span>}
        action={<Link href={`/dapur/${me.kitchen.slug}`} className="text-sm font-bold text-purple hover:underline">Lihat halaman tokoku</Link>} />

      {s.open_complaints > 0 ? (
        <div role="status" className="mb-5 rounded-2xl border border-[#f0c94d] bg-yellow-soft px-4 py-3 text-[15px]">
          <b>{s.open_complaints} komplain pembeli</b> sedang ditinjau tim Frosmart. Pencairan untuk periode terkait ditahan sampai komplain selesai.
        </div>
      ) : null}

      <ul className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <li key={c.t}>
            <Link href={c.href} className={`flex h-full flex-col rounded-2xl border bg-white p-4 hover:border-ink/30 ${c.strong ? "border-purple" : "border-line"}`}>
              <span className="flex items-baseline justify-between gap-2">
                <span className={`font-mono text-[32px] font-semibold leading-none ${c.strong ? "text-purple" : ""}`}>{c.n}</span>
                <ArrowRight className="size-4 text-muted" aria-hidden />
              </span>
              <span className="mt-2 font-bold">{c.t}</span>
              <span className={`mt-0.5 text-sm ${c.warn ? "text-warn" : "text-muted"}`}>{c.d}</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section aria-labelledby="jadwal-h" className="rounded-2xl border border-line bg-white p-5">
          <h2 id="jadwal-h" className="text-lg font-bold">Jadwal jemput kurir</h2>
          {me.pickup_days?.length ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {me.pickup_days.map((d) => <li key={d.weekday} className="rounded-xl bg-ice px-3 py-2 text-sm text-ice-ink"><b>{d.day}</b> · {d.time} WIB</li>)}
            </ul>
          ) : <p className="mt-2 text-sm text-muted">Jadwal jemput belum diatur. Tim Frosmart akan mengaturnya bersamamu.</p>}
          <p className="mt-3 text-sm text-muted">Alamat jemput: {me.kitchen.pickup_address}</p>
          <p className="mt-3 text-sm text-muted">Siapkan pesanan beku di freezer sebelum jam jemput, lalu tandai <b className="text-ink">Siap dijemput</b> di halaman Pesanan.</p>
        </section>
        <section aria-labelledby="bantuan-h" className="rounded-2xl border border-line bg-white p-5">
          <h2 id="bantuan-h" className="text-lg font-bold">Cara kerja portal</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-muted">
            <li>Pesanan muncul di sini setelah pembayaran pembeli diverifikasi tim Frosmart.</li>
            <li>Kemas pesanan, tandai <b className="text-ink">Siap dijemput</b>. Kurir berpendingin dipesan oleh tim Frosmart.</li>
            <li>Ubah produk, harga, atau foto kapan saja. Perubahan tampil di toko setelah disetujui admin. Stok berubah langsung.</li>
            <li>Pesanan yang selesai dibayar setiap minggu sebesar harga distributor × jumlah terjual (lihat Pencairan).</li>
          </ol>
          <a href={waLink(FROSMART_WA, `Halo Frosmart, saya dari ${me.kitchen.name}.`)} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-bold text-purple hover:underline">
            Tanya tim Frosmart · WhatsApp {phoneDisplay(FROSMART_WA)}
          </a>
        </section>
      </div>
    </>
  );
}
