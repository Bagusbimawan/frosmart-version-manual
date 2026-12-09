"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRight, Search } from "lucide-react";
import { Button, Empty, SkeletonList, cn, inputClass, rupiah } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import type { AdminOrder, ShipList, ShipRow, ShipTab } from "@/lib/types";
import { ShipmentForm } from "./ShipmentForm";
import { MobileTop } from "./Shell";

const TABS: [ShipTab, string, string][] = [
  ["perlu_kurir", "Perlu pesan kurir", "Pesan kurir"], ["dikemas", "Dikemas", "Dikemas"], ["dikirim", "Dikirim", "Dikirim"],
  ["diterima", "Diterima", "Diterima"], ["selesai", "Selesai", "Selesai"], ["dibatalkan", "Dibatalkan", "Dibatalkan"],
];
const selectCls = cn(inputClass.replace("w-full ", ""), "h-12 w-auto pr-9");
const shortName = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1]![0]}.` : n; };

function useBoard() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const f = {
    tab: (TABS.some((t) => t[0] === sp.get("tab")) ? sp.get("tab") : "perlu_kurir") as ShipTab,
    q: sp.get("q") ?? "", kitchen: sp.get("dapur") ?? "", date: sp.get("tanggal") ?? "all", sort: sp.get("urut") ?? "terdekat", pick: sp.get("pilih") ?? "",
  };
  const set = (patch: Partial<typeof f>) => {
    const n = { ...f, ...patch };
    const q = new URLSearchParams();
    if (n.tab !== "perlu_kurir") q.set("tab", n.tab);
    if (n.q) q.set("q", n.q);
    if (n.kitchen) q.set("dapur", n.kitchen);
    if (n.date !== "all") q.set("tanggal", n.date);
    if (n.sort !== "terdekat") q.set("urut", n.sort);
    if (n.pick) q.set("pilih", n.pick);
    router.replace(`${path}${q.size ? `?${q}` : ""}`, { scroll: false });
  };
  return { f, set };
}

function rowSub(r: ShipRow) {
  return `${r.kitchen_city} → ${r.dest_city} · ${r.item_count} barang`;
}

function RowCard({ r, active, onPick }: { r: ShipRow; active: boolean; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} aria-current={active ? "true" : undefined}
      className={cn("block w-full rounded-2xl border bg-white px-4 py-3 text-left hover:border-purple/60", active ? "border-2 border-purple px-[15px] py-[11px]" : "border-line")}>
      <div className="flex items-center justify-between gap-2">
        <span className="num text-[14px] font-semibold">{r.order_no} · {r.seq}/{r.ship_count}</span>
        <span className={cn("num text-[13px] font-semibold", r.slot ? "text-purple" : "text-muted")}>{r.slot ? `jemput ${r.slot}` : "belum dijadwal"}</span>
      </div>
      <p className="font-bold">{r.kitchen_name} → {shortName(r.buyer_name)}</p>
      <p className="text-[14px] text-muted">{rowSub(r)}</p>
      {r.kitchen_issue ? <p className="mt-1 text-[13px] font-bold text-warn">Kendala dari dapur: {r.kitchen_issue}</p> : null}
      {r.production_status && r.production_status !== "selesai" && (r.status === "menunggu_jadwal" || r.status === "dikemas")
        ? <p className="mt-1 text-[13px] font-semibold text-purple">Pre-order · {r.production_status === "diproduksi" ? "sedang diproduksi" : "menunggu produksi"}</p> : null}
      {r.kitchen_ready_at && (r.status === "menunggu_jadwal" || r.status === "dikemas")
        ? <p className="mt-1 text-[13px] font-bold text-success">Dapur: siap dijemput sejak {timeWIB(r.kitchen_ready_at)}</p> : null}
    </button>
  );
}

function Panel({ pick }: { pick: string }) {
  const [no, seqS] = pick.split("/");
  const seq = Number(seqS) || 1;
  const { data, isLoading, error } = useQuery({ queryKey: ["order", no], queryFn: () => api<AdminOrder>(`/orders/${no}`), enabled: !!no });
  if (isLoading) return <div className="rounded-[18px] border border-line bg-white p-5"><SkeletonList rows={4} /></div>;
  if (error || !data) return <Empty className="rounded-[18px] border border-line bg-white" title="Pesanan tidak ditemukan" description={error instanceof ApiError ? error.message : ""} />;
  const s = data.shipments.find((x) => x.seq === seq) ?? data.shipments[0];
  if (!s) return null;
  return <ShipmentForm d={data} s={s} />;
}

/** Admin-Pesanan.jpg (desktop) · Admin-M-Pesanan--daftar.jpg (mobile). */
export function OrdersBoard() {
  const { f, set } = useBoard();
  const sid = useId();
  const [q, setQ] = useState(f.q);
  useEffect(() => setQ(f.q), [f.q]);
  useEffect(() => { const t = setTimeout(() => { if (q !== f.q) set({ q }); }, 350); return () => clearTimeout(t); }); // eslint-disable-line react-hooks/exhaustive-deps
  const qs = new URLSearchParams({ tab: f.tab, q: f.q, kitchen: f.kitchen, date: f.date, sort: f.sort });
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["ships", f.tab, f.q, f.kitchen, f.date, f.sort],
    queryFn: () => api<ShipList>(`/orders?${qs}`), placeholderData: keepPreviousData, refetchInterval: 30_000,
  });
  const items = data?.items ?? [];
  const pick = f.pick || (items[0] ? `${items[0].order_no}/${items[0].seq}` : "");
  const counts = data?.counts;
  const count = (t: ShipTab) => (counts && t in counts ? counts[t as keyof typeof counts] : undefined);

  const emptyEl = error ? (
    <div role="alert" className="rounded-2xl border border-line bg-white p-5"><p className="font-bold">Daftar belum bisa dimuat</p><p className="text-sm text-muted">{error instanceof ApiError ? error.message : "Periksa koneksi."}</p><Button size="sm" variant="outline" className="mt-3" onClick={() => refetch()}>Coba lagi</Button></div>
  ) : f.q ? (
    <Empty className="rounded-2xl border border-line bg-white" title={`Tidak ada kiriman “${f.q}”`} description="Cek lagi nomor pesanan, nama pembeli, atau no. resi." action={<Button variant="outline" onClick={() => set({ q: "" })}>Hapus pencarian</Button>} />
  ) : (
    <Empty className="rounded-2xl border border-line bg-white" title="Tidak ada kiriman di sini" description={f.date !== "all" ? "Coba lihat semua tanggal jemput." : "Kiriman muncul setelah pembayaran diterima."}
      action={f.date !== "all" ? <Button variant="outline" onClick={() => set({ date: "all" })}>Semua tanggal</Button> : undefined} />
  );

  // Mobile: dikelompokkan per jam jemput + dapur.
  const groups = new Map<string, ShipRow[]>();
  for (const r of items) {
    const key = `${r.slot ? `Jemput ${r.slot}` : "Belum dijadwal"} · ${r.kitchen_name}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const tabsEl = (pills: boolean) => (
    <nav aria-label="Status kiriman" className={cn("flex gap-2 overflow-x-auto [scrollbar-width:none]", pills && "-mx-4 px-4")}>
      {TABS.map(([k, label, short]) => {
        const n = count(k);
        return (
          <button key={k} type="button" onClick={() => set({ tab: k, pick: "" })} aria-current={f.tab === k ? "page" : undefined}
            className={cn("h-10 shrink-0 rounded-full border px-4 text-[15px] font-bold", f.tab === k ? "border-ink bg-ink text-white" : "border-line bg-white")}>
            {pills ? short : label}{n ? ` · ${n}` : ""}
          </button>
        );
      })}
    </nav>
  );

  return (
    <>
      <div className="lg:hidden">
        <MobileTop back="/" title="Pesanan & pengiriman" />
        <div className="space-y-3 px-4 py-4">
          {tabsEl(true)}
          {isLoading ? <SkeletonList rows={3} slowHint="Memuat kiriman… lebih dari 10 detik? Cek koneksi." /> : items.length === 0 ? emptyEl : (
            [...groups].map(([g, rows]) => (
              <section key={g} aria-label={g}>
                <h2 className="label-mono mb-2 mt-1 text-[12px] text-muted">{g}</h2>
                <ul className="space-y-2.5">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <Link href={`/pesanan/${r.order_no}/kiriman/${r.seq}`} className="block rounded-2xl border border-line bg-white px-4 py-3">
                        <div className="flex items-center justify-between">
                          <span className="num text-[14px] font-semibold">{r.order_no} · {r.seq}/{r.ship_count}</span>
                          <span className={cn("text-[13px] font-bold", r.tracking_no ? "text-success" : "text-purple")}>{r.tracking_no ? "resi ada" : "resi belum"}</span>
                        </div>
                        <p className="font-bold">→ {shortName(r.buyer_name)} · {r.dest_city}</p>
                        <p className="text-[14px] text-muted">{r.item_count} barang · ongkir ditagih {rupiah(r.shipping_charged)}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>

      <div className="hidden px-8 py-7 lg:block">
        <h1 className="font-heading text-[36px] leading-none">Pesanan &amp; pengiriman</h1>
        <div className="mt-5">{tabsEl(false)}</div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[260px] flex-1 lg:max-w-[340px]">
            <label htmlFor={sid} className="sr-only">Cari kiriman</label>
            <Search size={18} aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input id={sid} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari no. pesanan, pembeli, atau resi" className={cn(inputClass, "h-12 pl-10")} />
          </div>
          <label className="sr-only" htmlFor={`${sid}-k`}>Dapur</label>
          <select id={`${sid}-k`} value={f.kitchen} onChange={(e) => set({ kitchen: e.target.value, pick: "" })} className={selectCls}>
            <option value="">Semua dapur</option>
            {data?.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
          <label className="sr-only" htmlFor={`${sid}-d`}>Tanggal jemput</label>
          <select id={`${sid}-d`} value={f.date} onChange={(e) => set({ date: e.target.value, pick: "" })} className={selectCls}>
            <option value="today">Jemput hari ini</option>
            <option value="tomorrow">Jemput besok</option>
            <option value="all">Semua tanggal</option>
          </select>
          <label className="sr-only" htmlFor={`${sid}-s`}>Urutan</label>
          <select id={`${sid}-s`} value={f.sort} onChange={(e) => set({ sort: e.target.value })} className={selectCls}>
            <option value="terdekat">Jam jemput terdekat</option>
            <option value="terlama">Dibayar paling lama</option>
          </select>
          {pick ? <Link href={`/pesanan/${pick.split("/")[0]}`} className="ml-auto inline-flex items-center gap-1 text-[15px] font-bold text-purple hover:underline">Buka detail lengkap {pick.split("/")[0]}<ArrowRight size={16} aria-hidden /></Link> : null}
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[300px_1fr]">
          <div>
            {isLoading ? <SkeletonList rows={3} slowHint="Memuat kiriman… lebih dari 10 detik? Cek koneksi." /> : items.length === 0 ? emptyEl : (
              <ul className="space-y-2.5">
                {items.map((r) => (
                  <li key={r.id}><RowCard r={r} active={pick === `${r.order_no}/${r.seq}`} onPick={() => set({ pick: `${r.order_no}/${r.seq}` })} /></li>
                ))}
              </ul>
            )}
          </div>
          {pick ? <Panel key={pick} pick={pick} /> : null}
        </div>
      </div>
    </>
  );
}
