"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageOff } from "lucide-react";
import { Button, Chip, ConfirmDialog, Empty, SkeletonList, Switch, cn, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { SellerHome as HomeData, SellerMe, SellerShipment } from "@/lib/seller";
import { Panel } from "./Shell";
import { dayMonth, greeting, longDay, pickupSummary, rupiahShort, todayAt, untilText, weekdayWIB } from "./fmt";

export function Thumb({ src, size = 44 }: { src: string; size?: number }) {
  return (
    <span className="relative block shrink-0 overflow-hidden rounded-lg bg-line" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- foto publik dari storage */}
      {src ? <img src={src} alt="" className="absolute inset-0 size-full object-cover" /> : <ImageOff className="absolute inset-0 m-auto size-4 text-muted" aria-hidden />}
    </span>
  );
}

export const shipRef = (s: SellerShipment) => `${s.order_no} · ${s.seq}/${s.shipment_count}`;
export const itemsLine = (s: SellerShipment) => s.items.map((i) => `${i.product_name} ×${i.qty}`).join("; ");
export const PROD_LABEL: Record<string, [string, "yellow" | "purple" | "success"]> = {
  menunggu: ["Menunggu produksi", "yellow"], diproduksi: ["Sedang diproduksi", "purple"], selesai: ["Selesai diproduksi", "success"],
};

/** Sakelar "Terima pesanan" — mati = produk tampil "Dapur libur" dan tidak bisa dibeli. */
function AcceptSwitch({ value, onChanged, mobile }: { value: boolean; onChanged: () => void; mobile?: boolean }) {
  const toast = useToast();
  const [on, setOn] = useState(value);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn(value), [value]);
  const save = async (v: boolean) => {
    setBusy(true);
    try {
      await api("/kitchen/settings", { method: "PATCH", body: { accepting_orders: v } });
      setOn(v);
      setConfirm(false);
      toast({ title: v ? "Dapur menerima pesanan lagi" : "Terima pesanan dimatikan", description: v ? undefined : "Produk tampil \"Dapur libur\" dan tidak bisa dibeli." });
      onChanged();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const sw = <Switch checked={on} disabled={busy} label="Terima pesanan" labelHidden onChange={(v) => (v ? void save(true) : setConfirm(true))} />;
  return (
    <>
      {mobile ? (
        <div className="flex items-center justify-between gap-3 rounded-[18px] border border-line bg-white p-5">
          <div><p className="text-[17px] font-bold">Terima pesanan</p><p className="text-[15px] text-muted">Matikan kalau dapur libur mendadak</p></div>
          {sw}
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-white py-2 pl-4 pr-2"><span className="text-[15px] font-semibold">Terima pesanan</span>{sw}</div>
      )}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => void save(false)} loading={busy} title="Matikan terima pesanan?" confirmLabel="Matikan">
        <p>Semua produkmu tampil <b>&ldquo;Dapur libur&rdquo;</b> dan tidak bisa dibeli sampai kamu menyalakannya lagi. Pesanan yang sudah dibayar tetap harus dikemas.</p>
        <p className="mt-2 text-sm text-muted">Libur terjadwal (mis. servis freezer)? Pakai &ldquo;Tutup sementara&rdquo; di Profil dapur.</p>
      </ConfirmDialog>
    </>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub: string; tone: "yellow" | "purple" | "green" | "ice" }) {
  const top = { yellow: "border-t-yellow", purple: "border-t-[#C9B6F2]", green: "border-t-[#9CD8B4]", ice: "border-t-[#A9CCE0]" }[tone];
  return (
    <div className={cn("rounded-[18px] border border-line border-t-4 bg-white px-5 py-4", top)}>
      <p className="text-[14px] text-muted">{label}</p>
      <p className="mt-1 font-heading text-[32px] leading-tight">{value}</p>
      <p className="mt-1 text-[13px] text-muted">{sub}</p>
    </div>
  );
}

function MobileStat({ value, title, sub, tone, href }: { value: React.ReactNode; title: string; sub: string; tone: string; href: string }) {
  return (
    <Link href={href} className={cn("block rounded-[18px] border border-line border-l-[6px] bg-white p-4", tone)}>
      <p className="font-heading text-[30px] leading-none">{value}</p>
      <p className="mt-2 font-bold">{title}</p>
      <p className="text-[14px] text-muted">{sub}</p>
    </Link>
  );
}

export function SellerHomeView({ me }: { me: SellerMe }) {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["seller-home"], queryFn: () => api<HomeData>("/kitchen/home"), refetchInterval: 60_000 });
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["seller-home"] }); };

  const k = me.kitchen;
  const today = me.pickup_days?.find((d) => d.weekday === weekdayWIB(now));
  const pickupTime = today?.time ?? "";
  const until = pickupTime ? untilText(todayAt(pickupTime, now), now) : "";
  const closedNow = !!(k.closed_from && k.closed_until && k.closed_from <= new Date().toISOString().slice(0, 10) && k.closed_until >= new Date().toISOString().slice(0, 10));
  const open = k.accepting_orders && !closedNow;
  const first = me.member.name;

  if (isLoading) return <SkeletonList rows={5} />;
  if (isError || !data) return <Empty title="Beranda belum termuat" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />;
  const d = data.dashboard;
  const toPack = data.pickup.filter((s) => !s.kitchen_ready_at);
  const readyCount = data.pickup.length - toPack.length;
  const prepShort = data.prep.map((p) => `${p.name.split(" ")[0]} ×${p.qty}`);

  return (
    <>
      {/* ---------- HP ---------- */}
      <div className="space-y-4 lg:hidden">
        <div>
          <p className="label-mono text-[13px] text-muted">{longDay(now).replace(/ \d{4}$/, "").toUpperCase()} · {`${String(now.getHours()).padStart(2, "0")}.${String(now.getMinutes()).padStart(2, "0")}`}</p>
          <h1 className="font-heading text-[32px] leading-tight">{greeting(now)[0]!.toUpperCase() + greeting(now).slice(1)}, {first}</h1>
        </div>
        <section className="rounded-[24px] bg-purple-dark p-6 text-white">
          <p className="label-mono text-[13px] font-semibold text-yellow">
            {pickupTime ? `JEMPUT ${pickupTime}${until ? ` · ${until.toUpperCase()} LAGI` : ""}` : "TIDAK ADA JADWAL JEMPUT HARI INI"}
          </p>
          <h2 className="mt-2 font-heading text-[28px] leading-tight">{toPack.length ? `${toPack.length} kiriman perlu dikemas` : "Semua kiriman sudah siap"}</h2>
          {prepShort.length ? <p className="mt-2 text-[16px] text-white/80">{prepShort.join(" · ")}</p> : null}
          <Link href="/penjual/pesanan" className="mt-5 inline-flex h-12 items-center rounded-xl bg-yellow px-5 font-bold text-ink">{toPack.length ? "Mulai kemas" : "Lihat pesanan"}</Link>
        </section>
        <div className="grid grid-cols-2 gap-3">
          <MobileStat value={d.low_stock} title="Stok menipis" sub={d.low_stock_names || "Semua aman"} tone="border-l-[#F0B98A]" href="/penjual/produk" />
          <MobileStat value={d.complaints_need_reply} title="Komplain" sub={d.complaints_need_reply ? "tanggapi sebelum batas waktu" : "tidak ada yang perlu ditanggapi"} tone="border-l-yellow" href="/penjual/komplain" />
          <MobileStat value={rupiahShort(data.balance.available).replace(" ", "")} title="Saldo bisa cair" sub="ajukan kapan saja" tone="border-l-[#C9B6F2]" href="/penjual/pencairan" />
          <MobileStat value={d.rating_count ? d.rating_avg.toFixed(1).replace(".", ",") : "—"} title="Rating" sub={`${d.rating_count} ulasan`} tone="border-l-[#A9CCE0]" href="/penjual/komplain?tab=ulasan" />
        </div>
        <News items={data.news} />
        <AcceptSwitch value={k.accepting_orders} onChanged={refresh} mobile />
        <nav aria-label="Menu lain" className="grid grid-cols-2 gap-3">
          <Link href="/penjual/komplain" className="rounded-xl border border-line bg-white px-4 py-3 text-center font-bold">Komplain & ulasan</Link>
          <Link href="/penjual/profil" className="rounded-xl border border-line bg-white px-4 py-3 text-center font-bold">Profil dapur</Link>
        </nav>
      </div>

      {/* ---------- Desktop ---------- */}
      <div className="hidden lg:block">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-[38px] leading-tight">Selamat {greeting(now)}, {first}</h1>
            <p className="mt-1 text-[16px] text-muted">
              {longDay(now)} · {open ? "Dapur buka" : closedNow ? `Tutup sementara sampai ${dayMonth(k.closed_until!)}` : "Tidak menerima pesanan"}
              {me.pickup_days?.length ? ` · jemput ${pickupSummary(me.pickup_days)}` : ""}
            </p>
          </div>
          <AcceptSwitch value={k.accepting_orders} onChanged={refresh} />
        </div>
        <div className="grid grid-cols-4 gap-4">
          <Stat tone="yellow" label="Perlu dikemas hari ini" value={toPack.length} sub={`${pickupTime ? `jemput ${pickupTime}` : "belum ada jadwal"} · ${readyCount} sudah siap`} />
          <Stat tone="purple" label="Pre-order perlu diproduksi" value={d.preorders}
            sub={d.preorders ? `${d.preorder_qty} pak · target ${d.preorder_first === d.preorder_last ? dayMonth(d.preorder_first) : `${dayMonth(d.preorder_first).split(" ")[0]}–${dayMonth(d.preorder_last)}`}` : "tidak ada antrean"} />
          <Stat tone="green" label="Saldo bisa dicairkan" value={rupiahShort(data.balance.available)} sub={`dari ${data.balance.completed_orders} pesanan selesai`} />
          <Stat tone="ice" label="Rating dapur" value={d.rating_count ? d.rating_avg.toFixed(1).replace(".", ",") : "—"} sub={`${d.rating_count} ulasan · ${d.open_complaints} komplain baru`} />
        </div>

        <div className="mt-6 grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start gap-6">
          <div className="space-y-6">
            <Panel title={`Jemput hari ini${pickupTime ? ` · ${pickupTime}` : ""}`} id="jemput-h" action={until ? <Chip tone="yellow">dalam {until}</Chip> : null}>
              {data.pickup.length ? (
                <ul className="divide-y divide-line">
                  {data.pickup.map((s) => (
                    <li key={s.id} className="grid grid-cols-[200px_1fr_auto] items-center gap-4 py-3">
                      <span className="font-mono text-[14px] font-semibold">{shipRef(s)}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-bold">{itemsLine(s)}</span>
                        <span className="text-[14px] text-muted">→ {s.buyer_first_name} · {s.buyer_city}</span>
                      </span>
                      {s.kitchen_ready_at ? <Chip tone="success">Siap dijemput</Chip> : <Chip tone="yellow">Perlu dikemas</Chip>}
                    </li>
                  ))}
                </ul>
              ) : <p className="py-4 text-muted">Belum ada kiriman untuk dijemput. Pesanan muncul di sini setelah pembayaran diverifikasi admin.</p>}
              <div className="mt-4 flex gap-3">
                <Link href="/penjual/pesanan" className="inline-flex h-12 items-center rounded-xl bg-purple px-5 font-bold text-white">Buka pesanan masuk</Link>
                {data.pickup.length ? <Link href="/penjual/pesanan/label?tab=semua" className="inline-flex h-12 items-center rounded-xl border border-line px-5 font-bold">Cetak semua label</Link> : null}
              </div>
            </Panel>

            <Panel title="Pre-order perlu diproduksi" id="po-h" action={data.preorders.length ? <Chip tone="success">sudah dibayar</Chip> : null}>
              {data.preorders.length ? (
                <ul className="divide-y divide-line">
                  {data.preorders.flatMap((s) => s.items.filter((i) => i.preorder_days).map((i) => (
                    <li key={`${s.id}-${i.product_id}`} className="flex items-center gap-3 py-3">
                      <Thumb src={i.image} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-bold">{i.product_name} × {i.qty}</span>
                        <span className="text-[14px] text-muted">{s.order_no}{s.produce_by ? ` · siap paling lambat ${dayMonth(s.produce_by)}` : ""}</span>
                      </span>
                      {s.production_status ? <Chip tone={PROD_LABEL[s.production_status]![1]}>{PROD_LABEL[s.production_status]![0]}</Chip> : null}
                    </li>
                  )))}
                </ul>
              ) : <p className="py-4 text-muted">Tidak ada pre-order yang menunggu produksi.</p>}
              <Link href="/penjual/pesanan?tab=preorder" className="mt-4 inline-flex h-12 items-center rounded-xl border border-line px-5 font-bold">Lihat antrean pre-order</Link>
            </Panel>
          </div>

          <div className="space-y-6">
            <Panel title={`Siapkan untuk jemput${pickupTime ? ` ${pickupTime}` : ""}`} id="siap-h">
              {data.prep.length ? (
                <ul className="divide-y divide-line">
                  {data.prep.map((p) => (
                    <li key={p.name} className="flex justify-between py-2.5"><span>{p.name}</span><span className="font-mono font-semibold">{p.qty} {p.unit}</span></li>
                  ))}
                </ul>
              ) : <p className="py-3 text-muted">Belum ada yang perlu disiapkan.</p>}
            </Panel>
            <Panel title="Saldo dapur" id="saldo-h">
              <dl className="divide-y divide-line">
                <div className="grid grid-cols-[170px_1fr] py-2.5"><dt className="text-muted">Bisa dicairkan</dt><dd className="font-bold text-success">{rupiah(data.balance.available)}</dd></div>
                <div className="grid grid-cols-[170px_1fr] py-2.5"><dt className="text-muted">Tertahan</dt><dd>{rupiah(data.balance.held)}</dd></div>
                <div className="grid grid-cols-[170px_1fr] py-2.5"><dt className="text-muted">Pengajuan aktif</dt><dd>{data.active_request ? `${data.active_request.request_no} · ${rupiah(data.active_request.amount)}` : "—"}</dd></div>
              </dl>
              <div className="mt-4 flex gap-3">
                <Link href="/penjual/pencairan?ajukan=1" className="inline-flex h-12 items-center rounded-xl bg-purple px-5 font-bold text-white">Ajukan pencairan</Link>
                <Link href="/penjual/pencairan" className="inline-flex h-12 items-center rounded-xl border border-line px-5 font-bold">Rincian</Link>
              </div>
            </Panel>
            <News items={data.news} />
          </div>
        </div>
      </div>
    </>
  );
}

function News({ items }: { items: HomeData["news"] }) {
  return (
    <Panel title="Kabar dari admin" id="kabar-h">
      {items.length ? (
        <ul className="divide-y divide-line">
          {items.map((n) => {
            const body = <><p className="font-bold">{n.title}</p>{n.body ? <p className="text-muted">{n.body}</p> : null}</>;
            return <li key={n.id} className="py-3">{n.link ? <Link href={n.link} className="block hover:underline">{body}</Link> : body}</li>;
          })}
        </ul>
      ) : <p className="py-3 text-muted">Belum ada kabar.</p>}
    </Panel>
  );
}
