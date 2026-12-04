import Image from "next/image";
import Link from "next/link";
import { Truck } from "lucide-react";
import { Chip, CopyButton, DashedTimeline, PlaceholderChip, ProofPhoto, TempLogSlip, cn, rupiah, shortDateTime, timeWIB, type ChipTone } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import type { OrderDetail, ShipmentView } from "@/lib/types";
import { waOrderHelp } from "@/lib/wa";
import { ConfirmReceivedButton } from "./actions";
import { btnOutline } from "./status";

const KINDS = [["dapur_segel", "Penjual · tersegel"], ["di_box", "Kurir · di box"], ["serah", "Saat diserahkan"], ["diterima", "Diterima pembeli"]] as const;

function chip(s: ShipmentView): [string, ChipTone] {
  switch (s.status) {
    case "dikirim": return ["Dikirim", "ice"];
    case "diterima": return ["Sampai", "success"];
    case "selesai": return ["Selesai", "neutral"];
    case "dikemas": return ["Dikemas", "yellow"];
    case "bermasalah": return ["Sedang dicek", "warn"];
    case "dibatalkan": return ["Dibatalkan", "neutral"];
  }
  return ["Menunggu jemput", "neutral"];
}

const at = (iso: string | null) => (iso ? shortDateTime(iso) : "");

function maskPhone(p: string) {
  const l = "0" + p.replace(/^62/, "");
  return l.length >= 8 ? `${l.slice(0, 4)}-xxxx-${l.slice(-4)}` : l;
}

function Moving({ s, d, total }: { s: ShipmentView; d: OrderDetail; total: number }) {
  const tl = [
    s.delivered_at ? { title: "Diterima", time: at(s.delivered_at), description: "Kiriman sampai di alamat." } : null,
    s.shipped_at ? { title: "Dikirim", time: at(s.shipped_at), description: "Admin memasukkan resi dan foto pickup." } : null,
    s.packed_at ? { title: "Dikemas di dapur", time: at(s.packed_at) } : null,
    d.verified_at ? { title: "Pembayaran diverifikasi", time: at(d.verified_at) } : null,
  ].filter(Boolean) as { title: string; time: string; description?: string }[];
  const t = (stage: string) => s.temps.find((x) => x.stage === stage);
  const rows = [
    { time: t("jemput") ? timeWIB(t("jemput")!.at) : undefined, label: "Pickup di dapur", value: t("jemput")?.temp_c ?? null },
    { time: t("perjalanan") ? timeWIB(t("perjalanan")!.at) : undefined, label: "Di perjalanan", value: t("perjalanan")?.temp_c ?? null },
    { time: t("tiba") ? timeWIB(t("tiba")!.at) : undefined, label: "Diterima", value: t("tiba")?.temp_c ?? null },
  ].filter((r, i) => i !== 1 || r.value != null);
  const [label, tone] = chip(s);
  return (
    <section aria-label={`Kiriman ${s.seq}`} className="overflow-hidden rounded-[18px] border border-line bg-white">
      <header className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
        <h2 className="font-bold sm:text-[16px]"><span className="label-mono mr-2 hidden text-muted sm:inline">Kiriman {s.seq}/{total}</span>{s.kitchen_name}</h2>
        <Chip tone={tone}>{label}</Chip>
      </header>
      <div className="grid grid-cols-1 gap-5 px-5 py-4 sm:grid-cols-[1fr_310px]">
        <div className="min-w-0">
          <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-[15px]">
            <dt className="text-muted">Pengiriman</dt><dd className="font-bold">{s.method_label}</dd>
            <dt className="text-muted">Kurir</dt><dd>{s.courier_name ?? "—"}{s.courier_phone ? ` · ${maskPhone(s.courier_phone)}` : ""}</dd>
            <dt className="text-muted">No. resi</dt>
            <dd className="flex items-center gap-2">
              {s.tracking_no ? <><span className="font-mono font-semibold tracking-wide">{s.tracking_no}</span><CopyButton value={s.tracking_no} label="Salin no. resi" compact /></> : <PlaceholderChip>[BELUM ADA]</PlaceholderChip>}
            </dd>
            <dt className="text-muted">{s.status === "dikirim" ? "Estimasi tiba" : "Tiba"}</dt><dd>{s.status === "dikirim" ? s.eta_text || "—" : at(s.delivered_at)}</dd>
          </dl>
          <DashedTimeline className="mt-4 hidden sm:block" items={tl} />
        </div>
        <TempLogSlip className="justify-self-center sm:justify-self-end" rows={rows} />
        <div className="sm:col-span-2">
          <p className="label-mono mb-2 hidden text-muted sm:block">Foto serah terima</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {KINDS.map(([k, cap]) => {
              const ph = s.photos.find((x) => x.kind === k);
              return <ProofPhoto key={k} src={ph?.url} alt={`Foto ${cap.toLowerCase()} kiriman ${s.seq}`} caption={ph ? cap : undefined} emptyLabel={cap.split(" · ").at(-1)} className={cn(!ph && "max-sm:hidden")} />;
            })}
          </div>
        </div>
        <DashedTimeline className="sm:hidden" items={tl} />
      </div>
      {s.status === "dikirim" ? (
        <footer className="hidden items-center gap-3 border-t border-line bg-bg px-5 py-3.5 sm:flex">
          <p className="flex-1 text-[14px] text-muted">Paket sudah sampai dan masih beku? Konfirmasi supaya pesanan selesai.</p>
          <ConfirmReceivedButton orderNo={d.payment.order_no} seq={s.seq} label="Pesanan diterima" className="h-11 rounded-[11px] px-5" />
          <Link href={`/pesanan/${d.payment.order_no}/lapor`} className={cn(btnOutline, "border-line")}>Laporkan masalah</Link>
        </footer>
      ) : s.status === "diterima" ? (
        <footer className="flex items-center gap-3 border-t border-line bg-bg px-5 py-3.5">
          <p className="flex-1 text-[14px] text-muted">Kiriman sudah diterima. Ada masalah? Laporkan dalam {d.complaint_window_hours / 24}×24 jam.</p>
          <Link href={`/pesanan/${d.payment.order_no}/lapor`} className={cn(btnOutline, "border-line")}>Laporkan masalah</Link>
        </footer>
      ) : null}
    </section>
  );
}

function Waiting({ s, total }: { s: ShipmentView; total: number }) {
  const [label, tone] = chip(s);
  const when = s.pickup_at ? shortDateTime(s.pickup_at).replace(" · ", ", ") : s.slot_time ? `jadwal dapur ${s.slot_time}` : "dijadwalkan admin";
  return (
    <section aria-label={`Kiriman ${s.seq}`} className="overflow-hidden rounded-[18px] border border-line bg-white">
      <header className="flex items-center justify-between gap-2 border-b border-line px-5 py-4">
        <h2 className="font-bold sm:text-[16px]"><span className="label-mono mr-2 hidden text-muted sm:inline">Kiriman {s.seq}/{total}</span>{s.kitchen_name}</h2>
        <Chip tone={tone}>{label}</Chip>
      </header>
      <ul className="space-y-3 px-5 py-4">
        {s.items.map((it, i) => (
          <li key={i} className="flex items-center gap-4">
            <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-line">{it.image ? <Image src={it.image} alt="" fill sizes="56px" className="object-cover" /> : null}</span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">{it.name}</p>
              <p className="text-[14px] text-muted">Resi dan nama kurir muncul di sini setelah kurir menjemput paket.<span className="sm:hidden"> · jemput {when}</span></p>
            </div>
            {i === 0 ? <span className="num hidden text-[14px] text-muted sm:block">Jadwal jemput: {when}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Pesanan.jpg / Pesanan-M.jpg — lacak pengiriman per kiriman. */
export function TrackView({ d }: { d: OrderDetail }) {
  const p = d.payment;
  const ships = d.shipments;
  const moving = ships.filter((s) => s.status === "dikirim").length;
  const arrived = ships.filter((s) => ["diterima", "selesai"].includes(s.status)).length;
  const title = moving ? "Pesanan sedang dikirim" : arrived === ships.length && ships.length ? "Pesanan sudah sampai" : "Status pengiriman";
  const sub = moving ? `${moving} dari ${ships.length} kiriman di jalan` : arrived ? `${arrived} dari ${ships.length} kiriman sampai` : "Menunggu jemput";
  const first = ships.find((s) => s.status === "dikirim");
  const help = waOrderHelp(p.order_no);
  return (
    <>
      <MobileBackHeader backHref={`/pesanan/${p.order_no}`} title={<span className="block leading-tight">Detail pesanan<span className="num block text-[12px] font-semibold text-muted">{p.order_no}</span></span>} />
      <div className={cn("mx-auto max-w-[1280px] px-4 pt-4 sm:px-6 sm:pb-16 sm:pt-8 min-[1328px]:px-0", first ? "pb-28" : "pb-10")}>
        <nav aria-label="Lokasi" className="hidden text-[14px] text-muted sm:block">
          <Link href="/pesanan" className="hover:underline">Pesanan saya</Link> / <Link href={`/pesanan/${p.order_no}`} className="font-bold text-ink hover:underline">{p.order_no}</Link>
        </nav>
        <div className="hidden items-center gap-3 sm:mt-3 sm:flex">
          <h1 className="font-heading text-[38px] leading-none">{title}</h1>
          <Chip tone="ice">{sub}</Chip>
        </div>
        <div className="flex items-center gap-3 rounded-2xl bg-ice px-4 py-3 text-ice-ink sm:hidden">
          <Truck size={22} aria-hidden />
          <div><h1 className="font-bold">{moving ? "Sedang dikirim" : title}</h1><p className="text-[13px]">{sub}</p></div>
        </div>
        <div className="mt-4 grid grid-cols-1 items-start gap-4 sm:mt-6 sm:gap-5 lg:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-4 sm:space-y-5">
            {ships.map((s) => (["dikirim", "diterima", "selesai", "bermasalah"].includes(s.status) ? <Moving key={s.seq} s={s} d={d} total={ships.length} /> : <Waiting key={s.seq} s={s} total={ships.length} />))}
          </div>
          <aside className="space-y-4 sm:space-y-5">
            <section className="rounded-[18px] border border-line bg-white px-5 py-4">
              <div className="flex items-center justify-between"><h2 className="text-[17px] font-bold">Pembayaran</h2>{p.paid_at ? <Chip tone="success">Terverifikasi</Chip> : null}</div>
              <dl className="mt-2 space-y-1 text-[15px]">
                <div className="flex justify-between"><dt className="text-muted">Metode</dt><dd>Transfer bank</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Total dibayar</dt><dd className="font-bold">{rupiah(p.total_transfer)}</dd></div>
                {d.verified_at ? <div className="flex justify-between"><dt className="text-muted">Diverifikasi</dt><dd>{shortDateTime(d.verified_at)}</dd></div> : null}
              </dl>
              {p.proof?.url ? <a href={p.proof.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-[15px] font-bold text-purple hover:underline">Lihat bukti transfer</a> : null}
            </section>
            <section className="hidden rounded-[18px] border border-line bg-white px-5 py-4 sm:block">
              <h2 className="text-[17px] font-bold">Dikirim ke</h2>
              <p className="mt-2 text-[15px]"><b>{p.address.recipient}</b> · {p.address.phone_masked}</p>
              <p className="text-[15px] text-muted">{p.address.address}, {p.address.city} {p.address.postal_code}</p>
            </section>
            <section className="hidden rounded-[18px] border border-line bg-white px-5 py-4 sm:block">
              <h2 className="font-bold">Butuh bantuan soal pesanan ini?</h2>
              <p className="text-[15px] text-muted">Sertakan nomor pesanan {p.order_no}.</p>
              <a href={help} target="_blank" rel="noopener noreferrer" className="mt-3 flex h-12 items-center justify-center rounded-[11px] bg-wa-dark font-bold text-white">WhatsApp 0838-7935-7540</a>
            </section>
            <a href={help} target="_blank" rel="noopener noreferrer" className="flex h-12 items-center justify-center rounded-[14px] border border-line bg-white font-bold sm:hidden">Bantuan via WhatsApp</a>
          </aside>
        </div>
      </div>
      {first ? (
        <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-[1fr_1.7fr] gap-3 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:hidden">
          <Link href={`/pesanan/${p.order_no}/lapor`} className={cn(btnOutline, "h-12 border-line")}>Laporkan</Link>
          <ConfirmReceivedButton orderNo={p.order_no} seq={first.seq} label="Pesanan diterima" className="h-12 rounded-xl" />
        </div>
      ) : null}
    </>
  );
}
