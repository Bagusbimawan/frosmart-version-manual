import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Chip, rupiah, shortDateTime, type ChipTone } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { apiGet } from "@/lib/api-server";
import type { Payment } from "@/lib/types";

export const metadata: Metadata = { title: "Detail pesanan" };

// Ringkasan sementara. Detail lengkap per status (StatusPesanan--*) dibangun di Tahap 5.
const LABEL: Record<string, [string, ChipTone]> = {
  bayar: ["Menunggu pembayaran", "yellow"], verifikasi: ["Dicek admin", "purple"], ditolak: ["Bukti perlu diganti", "warn"],
  diterima: ["Pembayaran diterima", "success"], dikemas: ["Dikemas", "purple"], dikirim: ["Dikirim", "ice"],
  sampai: ["Sampai", "success"], selesai: ["Selesai", "success"], batal: ["Dibatalkan", "neutral"],
};

export default async function PesananDetail({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  const p = await apiGet<Payment>(`/orders/${encodeURIComponent(orderNo)}/payment`);
  const [label, tone] = LABEL[p.display.key] ?? ["—", "neutral"];
  const payHref = p.display.key === "verifikasi" || p.display.key === "ditolak" ? `/bayar/${p.order_no}/status` : p.display.key === "bayar" ? `/bayar/${p.order_no}` : null;
  return (
    <>
      <MobileBackHeader title={p.order_no} backHref="/" />
      <div className="mx-auto max-w-[880px] space-y-4 px-4 py-5 sm:px-6 sm:py-10 lg:px-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="num text-[18px] font-semibold">{p.order_no}</h1>
          <Chip tone={tone}>{label}</Chip>
        </div>
        {p.cancelled_reason ? <p className="rounded-xl bg-warn-soft px-4 py-3 text-[15px] text-warn">Dibatalkan: {p.cancelled_reason}. Stok sudah dikembalikan.</p> : null}
        <section className="rounded-2xl border border-line bg-white p-5">
          <ul className="space-y-3">
            {p.items.map((it, i) => (
              <li key={i} className="flex items-center gap-3">
                <span className="relative size-12 shrink-0 overflow-hidden rounded-[10px] bg-line">{it.image ? <Image src={it.image} alt="" fill sizes="48px" className="object-cover" /> : null}</span>
                <span className="flex-1"><b>{it.name}</b><span className="block text-sm text-muted">{it.qty} × {rupiah(it.unit_price)}</span></span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex justify-between border-t border-line pt-3"><span className="font-bold">Total transfer</span><b>{rupiah(p.total_transfer)}</b></div>
        </section>
        <section className="rounded-2xl border border-line bg-white p-5">
          <h2 className="font-bold">Riwayat status</h2>
          <ol className="mt-2 space-y-2 text-[15px]">
            {p.events.map((e, i) => <li key={i} className="flex gap-3"><span className="num w-28 shrink-0 text-[13px] text-muted">{shortDateTime(e.at)}</span>{e.message}</li>)}
          </ol>
        </section>
        {payHref ? <Link href={payHref} className="inline-flex h-12 items-center rounded-[11px] bg-purple px-5 font-bold text-white">Lihat pembayaran</Link> : null}
      </div>
    </>
  );
}
