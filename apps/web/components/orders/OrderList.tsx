import Image from "next/image";
import Link from "next/link";
import { Search } from "lucide-react";
import { Chip, Empty, cn, rupiah, shortDateTime, splitUniqueDigits, temp } from "@frosmart/ui";
import { MobileBackHeader, BellButton } from "@/components/layout/Chrome";
import type { MyOrder, MyOrders } from "@/lib/types";
import { BuyAgain } from "./shared";
import { btnOutline, btnPrimary, displayChip } from "./status";

const TABS: [string, string][] = [
  ["semua", "Semua"], ["belum_bayar", "Belum bayar"], ["dicek_admin", "Dicek admin"], ["diproses", "Diproses"],
  ["dikirim", "Dikirim"], ["selesai", "Selesai"], ["dibatalkan", "Dibatalkan"],
];

function remaining(deadline: string) {
  const m = Math.max(0, Math.round((new Date(deadline).getTime() - Date.now()) / 60000));
  const h = Math.floor(m / 60);
  return h ? `${h} jam${m % 60 ? ` ${m % 60} mnt` : ""}` : `${m} mnt`;
}

function hourWIB(iso: string) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "numeric", hourCycle: "h23" }).format(new Date(iso)));
}

/** Kalimat keterangan di bawah nama barang (desktop, mobile). */
function subline(o: MyOrder): [string, string, string?] {
  switch (o.display.key) {
    case "bayar":
      return [`Transfer sebelum ${shortDateTime(o.pay_deadline).replace(" · ", ", ")} WIB · sisa ${remaining(o.pay_deadline)}`,
        `Transfer sebelum ${shortDateTime(o.pay_deadline).replace(" · ", ", ")} · sisa ${remaining(o.pay_deadline).split(" ").slice(0, 2).join(" ")}`, "text-warn font-semibold"];
    case "ditolak":
      return [`Bukti perlu diganti sebelum ${shortDateTime(o.pay_deadline).replace(" · ", ", ")} WIB`, `Unggah ulang sebelum ${shortDateTime(o.pay_deadline).replace(" · ", ", ")}`, "text-warn font-semibold"];
    case "verifikasi": {
      const at = o.proof_at ? shortDateTime(o.proof_at).replace(" · ", " ") : "";
      const late = o.proof_at ? hourWIB(o.proof_at) >= 20 || hourWIB(o.proof_at) < 8 : false;
      return [`Bukti diunggah ${at}${late ? " · dicek mulai 08.00 WIB" : " · biasanya dicek < 1 jam"}`, `Bukti diunggah ${at}`];
    }
    case "diterima":
    case "dikemas":
      return o.next_pickup ? [`Dijadwalkan jemput ${shortDateTime(o.next_pickup).replace(" · ", ", ")}`, `Dijadwalkan jemput ${shortDateTime(o.next_pickup).replace(" · ", ", ")}`]
        : ["Menunggu jadwal jemput dari admin", "Menunggu jadwal jemput"];
    case "dikirim": {
      const parts = o.ship_statuses.map((s, i) => `kiriman ${i + 1} ${s === "dikirim" ? "sedang diantar" : s === "diterima" ? "sudah sampai" : s === "dikemas" ? "dikemas" : "menunggu jemput"}`);
      const t = parts.join(" · ");
      return [t.charAt(0).toUpperCase() + t.slice(1), (t.charAt(0).toUpperCase() + t.slice(1)).replace(/sedang diantar/g, "diantar")];
    }
    case "sampai":
      return ["Sudah sampai · cek dulu, lalu konfirmasi", "Sudah sampai · cek dulu, ya"];
    case "selesai": {
      const d = o.delivered_at ? shortDateTime(o.delivered_at).split(" · ")[0] : "";
      const tt = o.arrival_temp != null ? temp(o.arrival_temp) : null;
      return [`Diterima ${d}${tt ? ` · suhu saat tiba ${tt}` : ""}`, `Diterima ${d}${tt ? ` · tiba ${tt}` : ""}`];
    }
  }
  if (o.cancelled_by === "sistem") return ["Tidak ada dana terpotong. Stok sudah dikembalikan.", "Lewat batas transfer · tidak ada dana terpotong"];
  if (o.cancelled_by === "admin" && o.payment_status === "dibatalkan" && o.proof_at) return [`${o.cancelled_reason ?? "Dibatalkan admin"}. Dana dikembalikan ke rekeningmu.`, "Dana dikembalikan"];
  return ["Dibatalkan sebelum transfer. Tidak ada dana terpotong.", "Dibatalkan sebelum transfer"];
}

function Action({ o, mobile }: { o: MyOrder; mobile?: boolean }) {
  const cls = mobile ? "h-11 px-4 text-[15px]" : "h-12 px-5 text-[16px]";
  switch (o.display.key) {
    case "bayar": return <Link href={`/bayar/${o.order_no}`} className={cn(btnPrimary, cls)}>{mobile ? "Bayar" : "Bayar & unggah bukti"}</Link>;
    case "ditolak": return <Link href={`/bayar/${o.order_no}`} className={cn(btnPrimary, cls)}>{mobile ? "Unggah ulang" : "Unggah bukti baru"}</Link>;
    case "verifikasi": return <Link href={`/bayar/${o.order_no}/status`} className={cn(btnOutline, cls)}>Lihat status</Link>;
    case "dikirim":
    case "sampai": return <Link href={`/pesanan/${o.order_no}/lacak`} className={cn(btnOutline, cls, "border-2")}>{mobile ? "Lacak" : "Lacak pengiriman"}</Link>;
    case "selesai": return <BuyAgain orderNo={o.order_no} className={cn(cls, "border-line")} />;
    case "batal": return <BuyAgain orderNo={o.order_no} label="Pesan ulang" className={cn(cls, "border-line")} />;
  }
  return <Link href={`/pesanan/${o.order_no}`} className={cn(btnOutline, cls, "border-line")}>{mobile ? "Detail" : "Lihat detail"}</Link>;
}

function Amount({ o }: { o: MyOrder }) {
  const pre = ["bayar", "verifikasi", "ditolak"].includes(o.display.key);
  const label = o.display.key === "batal" ? "Tagihan" : pre ? "Nominal transfer" : "Total dibayar";
  const [head, tail] = splitUniqueDigits(o.total_transfer);
  return (
    <div className="sm:text-right">
      <p className="text-[13px] text-muted">{label}</p>
      <p className={cn("text-[19px] font-extrabold leading-tight sm:text-[22px]", o.display.key === "batal" && "text-muted line-through")}>
        {o.display.key === "bayar" ? <>{head}<span className="text-purple">{tail}</span></> : rupiah(o.total_transfer)}
      </p>
    </div>
  );
}

function Thumbs({ o }: { o: MyOrder }) {
  const imgs = o.images.length ? o.images : [""];
  return (
    <div className="flex shrink-0">
      {imgs.slice(0, 2).map((src, i) => (
        <span key={i} className={cn("relative size-16 overflow-hidden rounded-xl border-2 border-white bg-line", i > 0 && "-ml-5", o.display.key === "batal" && "grayscale")}>
          {src ? <Image src={src} alt="" fill sizes="64px" className="object-cover" /> : null}
        </span>
      ))}
    </div>
  );
}

function names(o: MyOrder) {
  const short = o.names.map((n) => n.split(" ").slice(0, 2).join(" "));
  const label = o.names.length === 1 ? o.names[0] : [...new Set(short.map((n) => n.split(" ")[0]))].join(", ");
  return label;
}

function Row({ o }: { o: MyOrder }) {
  const [chip, chipM, tone] = displayChip(o.display, o.cancelled_by);
  const [sub, subM, subCls] = subline(o);
  const highlight = o.display.key === "bayar" || o.display.key === "ditolak";
  return (
    <li className={cn("rounded-2xl border bg-white", highlight ? "border-[#f0c94d]" : "border-line", o.display.key === "batal" && "bg-white/70")}>
      {/* Desktop */}
      <div className="hidden items-center gap-5 px-5 py-4 sm:flex">
        <Thumbs o={o} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <Link href={`/pesanan/${o.order_no}`} className="num text-[15px] font-semibold hover:underline">{o.order_no}</Link>
            <Chip tone={tone}>{chip}</Chip>
          </div>
          <p className="mt-1 text-[15px]">{names(o)} · {o.ship_count} dapur · {o.item_count} barang</p>
          <p className={cn("text-[13px] text-muted", subCls)}>{sub}</p>
        </div>
        <Amount o={o} />
        <Action o={o} />
      </div>
      {/* Mobile */}
      <div className="p-4 sm:hidden">
        <div className="flex items-center justify-between gap-2">
          <Link href={`/pesanan/${o.order_no}`} className="num text-[14px] font-semibold">{o.order_no}</Link>
          <Chip tone={tone} className="px-2 py-0.5">{chipM}</Chip>
        </div>
        <Link href={`/pesanan/${o.order_no}`} className="mt-3 flex items-center gap-3">
          <span className="relative size-[52px] shrink-0 overflow-hidden rounded-xl bg-line">{o.images[0] ? <Image src={o.images[0]} alt="" fill sizes="52px" className={cn("object-cover", o.display.key === "batal" && "grayscale")} /> : null}</span>
          <span className="min-w-0">
            <span className="block font-bold leading-snug">{names(o)} · {o.item_count} barang</span>
            <span className={cn("block text-[13px] text-muted", subCls)}>{subM}</span>
          </span>
        </Link>
        <div className="mt-3 flex items-end justify-between gap-3 border-t border-line pt-3">
          <Amount o={o} />
          <Action o={o} mobile />
        </div>
      </div>
    </li>
  );
}

/** DaftarPesanan.jpg / DaftarPesanan-M.jpg */
export function OrderList({ data, tab, q, unread }: { data: MyOrders; tab: string; q: string; unread: number }) {
  const href = (t: string) => `/pesanan${t === "semua" && !q ? "" : `?${new URLSearchParams({ ...(t !== "semua" ? { tab: t } : {}), ...(q ? { q } : {}) })}`}`;
  const search = (
    <form action="/pesanan" role="search" className="relative w-full sm:w-[320px]">
      {tab !== "semua" ? <input type="hidden" name="tab" value={tab} /> : null}
      <label htmlFor="cari-pesanan" className="sr-only">Cari pesanan</label>
      <Search size={18} aria-hidden className="absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
      <input id="cari-pesanan" name="q" type="search" defaultValue={q} placeholder="Cari no. pesanan atau produk"
        className="h-12 w-full rounded-xl border border-line bg-white pl-11 pr-4 text-[15px] focus:border-purple focus:outline-none" />
    </form>
  );
  return (
    <>
      <MobileBackHeader title="Pesanan saya" backHref="/akun" right={<BellButton count={unread} />} />
      <div className="mx-auto max-w-[1280px] px-4 pb-24 pt-4 sm:px-6 sm:pb-16 sm:pt-12 min-[1328px]:px-0">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="hidden sm:block">
            <h1 className="font-heading text-[40px] leading-none">Pesanan saya</h1>
            <p className="mt-2 text-[15px] text-muted">Status diperbarui manual oleh tim Frosmart. Kamu juga dapat kabar lewat WhatsApp.</p>
          </div>
          <h1 className="sr-only">Pesanan saya</h1>
          {search}
        </div>
        <nav aria-label="Status pesanan" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:mt-6 sm:px-0">
          {TABS.map(([k, label]) => {
            const n = data.counts[k] ?? 0;
            const active = tab === k;
            return (
              <Link key={k} href={href(k)} aria-current={active ? "page" : undefined}
                className={cn("flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-bold sm:h-11",
                  active ? "border-ink bg-ink text-white" : "border-line bg-white")}>
                {label}
                {k === "belum_bayar" && n > 0 && !active ? <span className="grid size-5 place-items-center rounded-full bg-yellow text-[12px] text-ink">{n}</span> : <span className={active ? "" : "font-semibold"}>· {n}</span>}
              </Link>
            );
          })}
        </nav>
        {data.items.length === 0 ? (
          <Empty className="mt-5 rounded-2xl border border-line bg-white" title={q ? `Tidak ada pesanan “${q}”` : "Belum ada pesanan di sini"}
            description={q ? "Cek lagi nomor pesanan atau nama produk." : "Pesanan yang kamu buat muncul di sini lengkap dengan statusnya."}
            action={<Link href={q ? "/pesanan" : "/"} className={btnPrimary}>{q ? "Hapus pencarian" : "Mulai belanja"}</Link>} />
        ) : (
          <ul className="mt-4 space-y-3 sm:mt-5">
            {data.items.map((o) => <Row key={o.order_no} o={o} />)}
          </ul>
        )}
      </div>
    </>
  );
}
