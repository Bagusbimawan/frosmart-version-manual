"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Chip, Empty, WaButton, cn, rupiah, type ChipTone } from "@frosmart/ui";
import { api } from "@/lib/api-client";
import { dayLong, minutesText, rupiahShort, timeWIB, weekdayDateUpper } from "@/lib/format";
import type { Dashboard as D, PickupToday, QueueItem } from "@/lib/types";
import { MobileTop, useMe } from "./Shell";
import { logWa } from "./wa";

function remain(deadline: string) {
  const m = Math.max(0, Math.round((new Date(deadline).getTime() - Date.now()) / 60000));
  return m >= 60 ? `${Math.round(m / 60)} jam` : `${m} mnt`;
}

const QUEUE: Record<QueueItem["kind"], { chip: (q: QueueItem) => [string, ChipTone]; action: string; href?: (q: QueueItem) => string }> = {
  cek_bukti: { chip: () => ["Menunggu verifikasi", "purple"], action: "Cek bukti", href: (q) => `/verifikasi/${q.order_no}` },
  atur_kirim: { chip: () => ["Perlu pesan kurir", "yellow"], action: "Atur kirim", href: (q) => `/pesanan/${q.order_no}` },
  isi_suhu: { chip: () => ["Dikirim · tanpa suhu transit", "ice"], action: "Isi suhu", href: (q) => `/pesanan/${q.order_no}/kiriman/${q.seq}` },
  ingatkan_bayar: { chip: (q) => [`Batas bayar ${remain(q.pay_deadline)} lagi`, "warn"], action: "Ingatkan via WA" },
};

function QueueAction({ q }: { q: QueueItem }) {
  const def = QUEUE[q.kind];
  if (q.kind === "ingatkan_bayar" && q.wa) {
    return (
      <WaButton phone={q.wa.phone} text={q.wa.text} editable variant="outline" size="sm" recipientName={q.buyer_name}
        className="h-auto border-0 bg-transparent p-0 text-[15px] font-bold text-purple hover:bg-transparent hover:underline [&>svg]:hidden"
        onOpened={(t) => logWa({ ...q.wa!, text: t })}>
        {def.action}
      </WaButton>
    );
  }
  return <Link href={def.href!(q)} className="text-[15px] font-bold text-purple hover:underline">{def.action}</Link>;
}

function pickupChip(p: PickupToday): [string, ChipTone] {
  if (p.packages === 0) return ["Tidak ada paket", "neutral"];
  if (p.not_booked > 0) return ["Belum dipesan", "yellow"];
  if (p.with_resi === p.packed) return ["Kurir siap", "success"];
  return [`Resi ${p.with_resi}/${p.packages}`, "yellow"];
}

function StatCard({ label, value, sub, href, dark, className }: { label: string; value: React.ReactNode; sub?: React.ReactNode; href?: string; dark?: boolean; className?: string }) {
  const subEl = sub ? (
    href ? <Link href={href} className={cn("mt-2 inline-flex items-center gap-1 text-[14px] font-bold hover:underline", dark ? "text-yellow" : "text-purple")}>{sub}<ArrowRight size={14} aria-hidden /></Link>
      : <p className="mt-2 text-[14px] text-muted">{sub}</p>
  ) : null;
  return (
    <div className={cn("rounded-[18px] p-5", dark ? "bg-purple-dark text-white" : "border border-line bg-white", className)}>
      <p className={cn("text-[15px]", dark ? "text-white/80" : "text-muted")}>{label}</p>
      <p className="font-heading mt-1 text-[38px] leading-none">{value}</p>
      {subEl}
    </div>
  );
}

function Pickups({ items, compact }: { items: PickupToday[]; compact?: boolean }) {
  if (!items.length) return <p className="py-4 text-[15px] text-muted">Tidak ada jadwal jemput hari ini.</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map((p) => {
        const [label, tone] = pickupChip(p);
        return (
          <li key={p.id + p.time} className="flex items-center gap-4 py-3.5">
            <span className={cn("num w-12 shrink-0 text-[15px] font-semibold", compact ? "text-ink" : "text-purple")}>{p.time}</span>
            <div className="min-w-0 flex-1">
              <p className="font-bold leading-snug">{p.name}</p>
              <p className="text-[14px] text-muted">{p.packages} {compact ? "kiriman" : "paket"}{compact ? "" : ` · ${p.city}`}</p>
            </div>
            <Chip tone={tone}>{label}</Chip>
          </li>
        );
      })}
    </ul>
  );
}

function greet(d: Date) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "numeric", hourCycle: "h23" }).format(d));
  return h < 11 ? "Pagi" : h < 15 ? "Siang" : h < 18 ? "Sore" : "Malam";
}

/** Admin-Dashboard.jpg / Admin-M-Beranda.jpg */
export function Dashboard({ initial }: { initial: D }) {
  const me = useMe();
  const { data = initial } = useQuery({ queryKey: ["dashboard"], queryFn: () => api<D>("/dashboard"), initialData: initial, refetchInterval: 60_000 });
  const d = data;
  const now = new Date(d.today);
  return (
    <>
      <MobileTop />
      {/* Mobile (AM1) */}
      <div className="space-y-3 px-4 py-4 lg:hidden">
        <p className="label-mono text-[12px] text-muted">{weekdayDateUpper(now)} · {timeWIB(now)}</p>
        <h1 className="font-heading text-[30px] leading-none">{greet(now)}, {me.name.split(" ")[0]}</h1>
        <div className="grid grid-cols-2 gap-3 pt-1">
          {[
            { n: d.verify_waiting, t: "Verifikasi pembayaran", s: d.verify_waiting ? `tertua ${minutesText(d.verify_oldest_minutes)}` : "semua sudah dicek", c: "border-l-yellow", href: "/verifikasi" },
            { n: d.need_courier, t: "Pesan kurir", s: d.first_pickup ? `jemput pertama ${d.first_pickup}` : "tidak ada antrean", c: "border-l-[#c4b5fd]", href: "/pesanan" },
            { n: d.open_complaints, t: "Komplain", s: d.complaint_due ? `sisa ${remain(d.complaint_due)}` : "tidak ada", c: "border-l-[#f0b48a]", href: "/komplain" },
            { n: d.new_applications, t: "Pengajuan dapur", s: "baru dari landing", c: "border-l-[#9cc3dc]", href: "/dapur" },
          ].map((c) => (
            <Link key={c.t} href={c.href} className={cn("rounded-2xl border border-line border-l-[5px] bg-white px-4 py-3.5", c.c)}>
              <p className="font-heading text-[30px] leading-none">{c.n}</p>
              <p className="mt-2 font-bold leading-snug">{c.t}</p>
              <p className="text-[13px] text-muted">{c.s}</p>
            </Link>
          ))}
        </div>
        <section className="rounded-2xl border border-line bg-white px-4 pt-3.5">
          <div className="flex items-center justify-between"><h2 className="text-[17px] font-bold">Jadwal jemput hari ini</h2><Link href="/pesanan" className="text-sm font-bold text-purple">Semua</Link></div>
          <Pickups items={d.pickups} compact />
        </section>
        <section className="rounded-2xl border border-line bg-white px-4 py-3.5">
          <h2 className="text-[17px] font-bold">Hari ini</h2>
          <dl className="mt-2 grid grid-cols-3 text-center">
            <div><dd className="font-heading text-[22px]">{rupiahShort(d.paid_today_sum)}</dd><dt className="text-[12px] text-muted">transfer masuk</dt></div>
            <div><dd className="font-heading text-[22px]">{d.new_orders_today}</dd><dt className="text-[12px] text-muted">pesanan baru</dt></div>
            <div><dd className="font-heading text-[22px]">{d.avg_verify_minutes} mnt</dd><dt className="text-[12px] text-muted">rata verifikasi</dt></div>
          </dl>
        </section>
      </div>

      {/* Desktop (A1) */}
      <div className="hidden px-8 py-7 lg:block">
        <p className="text-[15px] text-muted">{dayLong(now)}</p>
        <h1 className="font-heading text-[36px] leading-tight">Yang perlu dikerjakan hari ini</h1>
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-4 sm:grid-cols-2">
          <StatCard dark label="Menunggu verifikasi" value={d.verify_waiting}
            sub={d.verify_waiting ? `Paling lama ${minutesText(d.verify_oldest_minutes, true)}` : "Semua sudah dicek"} href={d.verify_waiting ? "/verifikasi" : undefined} />
          <StatCard label="Perlu dipesankan kurir" value={d.need_courier}
            sub={d.need_courier ? (d.first_pickup ? `Jemput sebelum ${d.first_pickup}` : "Lihat pesanan") : "Tidak ada antrean"} href={d.need_courier ? "/pesanan" : undefined} />
          <StatCard label="Dalam pengiriman" value={d.in_transit} sub={`${d.in_transit_no_temp} belum ada suhu transit`} />
          <StatCard label="Transfer terverifikasi hari ini" value={<span className="text-[32px]">{rupiah(d.paid_today_sum)}</span>} sub={`${d.paid_today_count} pesanan`} />
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_340px]">
          <section className="overflow-hidden rounded-[18px] border border-line bg-white">
            <div className="flex items-center justify-between px-5 py-4">
              <h2 className="text-[17px] font-bold">Antrean tindakan</h2>
              <Link href="/pesanan" className="text-sm font-bold text-purple hover:underline">Semua pesanan</Link>
            </div>
            {d.queue.length === 0 ? (
              <Empty className="border-t border-line" title="Tidak ada yang menunggu" description="Antrean bukti, kiriman, dan pengingat bayar kosong." />
            ) : (
              <table className="w-full text-left text-[15px]">
                <thead className="border-y border-line text-[13px] text-muted">
                  <tr><th className="px-5 py-2.5 font-semibold">Pesanan</th><th className="py-2.5 font-semibold">Pembeli</th><th className="py-2.5 font-semibold">Total</th><th className="py-2.5 font-semibold">Status</th><th className="px-5 py-2.5 text-right font-semibold">Aksi</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.queue.map((q, i) => {
                    const [label, tone] = QUEUE[q.kind].chip(q);
                    return (
                      <tr key={`${q.kind}-${q.order_no}-${q.seq}-${i}`}>
                        <td className="num px-5 py-3 text-[14px]">{q.order_no}</td>
                        <td className="py-3">{q.buyer_name}</td>
                        <td className="py-3">{rupiah(q.total_transfer)}</td>
                        <td className="py-3"><Chip tone={tone}>{label}</Chip></td>
                        <td className="px-5 py-3 text-right"><QueueAction q={q} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
          <section className="rounded-[18px] border border-line bg-white px-5 pt-4">
            <h2 className="border-b border-line pb-3 text-[17px] font-bold">Jadwal jemput hari ini</h2>
            <Pickups items={d.pickups} />
          </section>
        </div>
      </div>
    </>
  );
}
