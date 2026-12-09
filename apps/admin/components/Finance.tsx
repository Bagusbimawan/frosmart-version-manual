"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button, Chip, ConfirmDialog, Dialog, Empty, PlaceholderChip, SkeletonList, UploadError, WaButton, cn, inputClass, rupiah, useToast, type ChipTone } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { rupiahShort, timeWIB } from "@/lib/format";
import type { WaDraft } from "@/lib/types";
import { uploadAdmin } from "@/lib/upload";
import { useSave } from "@/lib/useSave";
import { PayoutRequests } from "./PayoutRequests";
import { MobileTop, initials } from "./Shell";
import { logWa } from "./wa";

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dm = (iso: string) => { const d = new Date(iso.length === 10 ? `${iso}T00:00:00+07:00` : iso); const w = new Date(d.getTime() + 7 * 3600_000); return `${w.getUTCDate()} ${BULAN[w.getUTCMonth()]}`; };
const digits = (s: string) => s.replace(/\D/g, "");
const dotted = (s: string | number) => digits(String(s)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const sel = cn(inputClass.replace("w-full ", ""), "h-12 w-auto pr-9");
const HD = "[HARGA DISTRIBUTOR]";

/* ---------- Pencairan ---------- */

interface PayoutRow {
  kitchen_id: string; name: string; pic_name: string; pic_phone: string; payout_bank: string | null; payout_account_no: string | null; payout_account_name: string | null;
  orders: number; items: number; product_value: number; cost_value: number; frosmart_margin: number | null; kitchen_refunds: number; kitchen_due: number | null; missing_cost?: string;
  status: "siap" | "ditahan" | "dibayar" | "kosong"; hold_reason?: string; paid_at?: string; paid_by?: string;
}
interface PayoutData {
  period: string; period_label: string; pay_day: string; items: PayoutRow[]; periods: { value: string; label: string }[];
  history: { id: string; period_start: string; period_end: string; paid_at: string; kitchen_due: number; kitchen_name: string; paid_by_name: string; proof_upload_id: string | null }[];
}
const pChip = (r: PayoutRow): [string, ChipTone] => r.status === "dibayar" ? [`Dibayar ${r.paid_at ? dm(r.paid_at) : ""}`, "success"]
  : r.status === "ditahan" ? [`Ditahan${r.hold_reason?.startsWith("menunggu komplain") ? ` · ${r.hold_reason.split(", ").length} komplain` : ""}`, "warn"]
  : r.status === "kosong" ? ["Tidak ada pesanan", "neutral"] : ["Siap dicairkan", "yellow"];

function PayoutPanel({ r, data, onDone }: { r: PayoutRow; data: PayoutData; onDone: () => void }) {
  const fid = useId();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: orders } = useQuery({ queryKey: ["payout-orders", r.kitchen_id, data.period], queryFn: () => api<{ items: { order_no: string; completed_at: string; amount: number; cost: number; cost_complete: boolean }[] }>(`/payouts/orders?kitchen=${r.kitchen_id}&period=${data.period}`) });
  const [amount, setAmount] = useState(r.kitchen_due != null ? dotted(r.kitchen_due) : "");
  const [proof, setProof] = useState<{ id: string; name: string } | null>(null);
  const [upErr, setUpErr] = useState<{ name: string; reason: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [hold, setHold] = useState(false);
  const [reason, setReason] = useState("");
  const [wa, setWa] = useState<WaDraft | null>(null);
  const { save, errors, busy } = useSave();
  const [label, tone] = pChip(r);
  const bank = [r.payout_bank, r.payout_account_no, r.payout_account_name].filter(Boolean).join(" · ");
  const open = r.status === "siap" || (r.status === "ditahan" && !r.hold_reason?.startsWith("menunggu komplain"));
  const ended = new Date(data.pay_day) <= new Date();
  const pick = async (f?: File) => {
    if (!f) return;
    setUpErr(null); setUploading(true);
    try { const u = await uploadAdmin(f, "payout_proof", { pdf: true }); setProof({ id: u.upload_id, name: f.name }); }
    catch (e) { setUpErr({ name: f.name, reason: e instanceof ApiError ? e.message : "Unggahan gagal." }); }
    finally { setUploading(false); }
  };
  const rows: [string, React.ReactNode][] = [
    ["Periode", data.period_label], ["Pesanan selesai", `${r.orders} pesanan · ${r.items} item`], ["Penjualan", rupiah(r.product_value)],
    ["Harga distributor", r.frosmart_margin != null ? <b key="c">{rupiah(r.cost_value)}</b> : <PlaceholderChip key="c">{HD}</PlaceholderChip>],
    ["Margin Frosmart", r.frosmart_margin != null ? rupiah(r.frosmart_margin) : "—"],
    ["Refund ditanggung", r.kitchen_refunds ? `−${rupiah(r.kitchen_refunds)}` : "Rp0"],
    ["Hak dapur", r.kitchen_due != null ? <b key="h">{rupiah(r.kitchen_due)}</b> : <PlaceholderChip key="h">[HARGA DISTRIBUTOR − REFUND]</PlaceholderChip>],
    ["Rekening dapur", bank || <PlaceholderChip key="b">[BANK · NO. REKENING · A.N.]</PlaceholderChip>],
  ];
  return (
    <section aria-label={`Pencairan ${r.name}`} className="rounded-[18px] border border-line bg-white p-5">
      <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-purple-soft font-bold text-purple">{initials(r.name)}</span>
        <h2 className="flex-1 text-[17px] font-bold">{r.name}</h2><Chip tone={tone}>{label}</Chip></div>
      <dl className="mt-3">{rows.map(([k, v]) => <div key={k} className="grid grid-cols-[140px_1fr] border-t border-line py-2 text-[15px]"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}</dl>
      {r.hold_reason ? <p className="mt-2 rounded-xl bg-warn-soft px-3.5 py-2.5 text-[14px] text-warn">Ditahan: {r.hold_reason}.</p> : null}
      {r.missing_cost ? <p className="mt-2 rounded-xl bg-yellow-soft px-3.5 py-2.5 text-[14px]">Harga distributor belum diisi saat pesanan dibuat untuk: <b>{r.missing_cost}</b>. Hak dapur tidak bisa dihitung otomatis. Isi nominal sesuai daftar harga distributor yang disepakati.</p> : null}
      <p className="label-mono mt-4 text-muted">Rincian pesanan · harga distributor ({Math.min(4, orders?.items.length ?? 0)} dari {orders?.items.length ?? 0})</p>
      <ul className="mt-1 divide-y divide-line">{orders?.items.slice(0, 4).map((o) => (
        <li key={o.order_no + o.completed_at} className="flex items-center gap-3 py-2 text-[14px]"><Link href={`/pesanan/${o.order_no}`} className="num flex-1 font-semibold text-purple">{o.order_no}</Link>
          <span className="text-muted">selesai {dm(o.completed_at)}</span><b className="w-[90px] text-right" title={`Harga jual ${rupiah(o.amount)}`}>{o.cost_complete ? rupiah(o.cost) : "—"}</b></li>))}</ul>
      <a href={`/api/v1/admin/payouts/export.csv?period=${data.period}`} className="mt-1 inline-block text-[14px] font-bold text-purple hover:underline">Unduh rincian CSV</a>
      {r.status === "dibayar" ? (
        <p className="mt-4 rounded-xl bg-success-soft px-4 py-3 text-[14px] text-success">Sudah dibayar {r.paid_at ? `${dm(r.paid_at)} ${timeWIB(r.paid_at)}` : ""}{r.paid_by ? ` oleh ${r.paid_by}` : ""}.</p>
      ) : open ? (
        <div className="mt-4 space-y-3">
          {!ended ? <p className="rounded-xl bg-ice px-3.5 py-2.5 text-[14px] text-ice-ink">Periode ini masih berjalan. Pencairan dibayar Senin, {dm(data.pay_day)}.</p> : null}
          <div><label htmlFor={`${fid}-a`} className="mb-1 block text-[14px] font-bold">Nominal ditransfer ke dapur</label>
            <input id={`${fid}-a`} inputMode="numeric" value={amount} onChange={(e) => setAmount(dotted(e.target.value))} placeholder={r.kitchen_due == null ? "Isi sesuai harga distributor" : ""} className={cn(inputClass, "h-11")} />
            {errors.amount ? <p className="mt-1 text-[13px] text-danger">{errors.amount}</p> : r.kitchen_due == null ? <p className="mt-1 text-[12px] text-muted">Sebagian produk belum punya harga distributor, jadi hak dapur belum dihitung otomatis.</p> : null}</div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
          <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className={cn("flex w-full items-center gap-3 rounded-2xl border border-dashed bg-[#fffdf6] px-4 py-3 text-left", errors.proof_upload_id ? "border-danger" : "border-[#d9cf9f]")}>
            <span className="grid size-10 place-items-center rounded-xl bg-purple-soft font-bold text-purple">{proof ? <Check size={18} aria-hidden /> : "+"}</span>
            <span><b className="block">{uploading ? "Mengunggah…" : proof ? proof.name : "Bukti transfer ke dapur"}</b><span className="text-[13px] text-muted">Dikirim ke WA PIC dapur</span></span></button>
          {upErr ? <UploadError fileName={upErr.name} reason={upErr.reason} onPickAgain={() => fileRef.current?.click()} /> : null}
          <label className="flex items-center gap-2.5 text-[14px]"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-[18px] accent-purple" />Dana sudah ditransfer dan mutasi keluar sudah dicek</label>
          {errors.status ? <p className="text-[13px] text-danger">{errors.status}</p> : null}
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <Button variant="outline" className="h-12 border-line" onClick={() => setHold(true)}>Tahan</Button>
            <Button className="h-12" disabled={!ended || !proof || !checked || !digits(amount)} onClick={() => setConfirm(true)}>Tandai sudah dibayar</Button>
          </div>
        </div>
      ) : null}
      {wa ? <div className="mt-3"><WaButton phone={wa.phone} text={wa.text} editable recipientName={r.pic_name} onOpened={(t) => { logWa({ ...wa, text: t }); toast({ title: "WA dibuka" }); }}>Kirim bukti ke PIC via WA</WaButton></div> : null}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} loading={busy} title={`Tandai ${rupiah(Number(digits(amount)))} sudah dibayar ke ${r.name}?`} confirmLabel="Ya, sudah dibayar" requireCheck="Saya sudah cek mutasi keluar"
        onConfirm={async () => { const res = await save<{ wa: WaDraft }>("/payouts", "POST", { kitchen_id: r.kitchen_id, period: data.period, amount: Number(digits(amount)), proof_upload_id: proof?.id, mutation_checked: checked }, "Pencairan ditandai dibayar"); setConfirm(false); if (res) { setWa(res.wa); onDone(); } }}>
        Pencairan dicatat dengan bukti transfer. Setelah itu, kirim bukti ke PIC dapur lewat WhatsApp.
      </ConfirmDialog>
      <Dialog open={hold} onClose={() => setHold(false)} title={`Tahan pencairan ${r.name}?`} footer={<><Button variant="outline" onClick={() => setHold(false)}>Batal</Button>
        <Button loading={busy} onClick={async () => { if (await save("/payouts", "POST", { kitchen_id: r.kitchen_id, period: data.period, hold: true, hold_reason: reason }, "Pencairan ditahan")) { setHold(false); onDone(); } }}>Tahan</Button></>}>
        <label htmlFor={`${fid}-r`} className="mb-1 block text-[14px] font-bold">Alasan</label>
        <input id={`${fid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mis. rekening dapur belum dikonfirmasi" className={cn(inputClass, "h-11")} />
        {errors.hold_reason ? <p className="mt-1 text-[13px] text-danger">{errors.hold_reason}</p> : null}
      </Dialog>
    </section>
  );
}

/** Admin-Pencairan.jpg */
export function Payouts() {
  const qc = useQueryClient();
  const [period, setPeriod] = useState("");
  const [pick, setPick] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["payouts", period], queryFn: () => api<PayoutData>(`/payouts${period ? `?period=${period}` : ""}`), placeholderData: keepPreviousData });
  if (isLoading || !data) return <div className="p-8"><SkeletonList rows={5} /></div>;
  const items = data.items;
  const current = items.find((i) => i.kitchen_id === pick) ?? items.find((i) => i.status !== "kosong") ?? items[0];
  const total = items.reduce((a, i) => a + (i.kitchen_due ?? 0), 0);
  const count = (s: string) => items.filter((i) => i.status === s).length;
  const held = items.filter((i) => i.status === "ditahan");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["payouts"] });
  return (
    <>
      <MobileTop back="/lainnya" title="Pencairan dapur" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 basis-[420px]"><h1 className="font-heading hidden text-[36px] leading-none lg:block">Pencairan ke dapur</h1>
            <p className="mt-2 text-[15px] text-muted">Hak dapur = harga distributor × jumlah terjual dari pesanan berstatus Selesai, dikurangi refund yang ditanggung dapur. Pesanan dengan komplain terbuka ditahan sampai selesai.</p></div>
          <label className="sr-only" htmlFor="periode">Periode</label>
          <select id="periode" value={data.period} onChange={(e) => { setPeriod(e.target.value); setPick(""); }} className={sel}>{data.periods.map((p) => <option key={p.value} value={p.value}>{p.label} (mingguan)</option>)}</select>
          <a href={`/api/v1/admin/payouts/export.csv?period=${data.period}`} className="inline-flex h-12 items-center rounded-[11px] border border-ink/80 bg-white px-4 font-bold hover:bg-bg">Unduh rekap</a>
        </div>
        <div className="mt-5"><PayoutRequests /></div>
        <h2 className="text-[19px] font-bold">Rekap mingguan</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[["Hak dapur periode ini", rupiahShort(total), `${items.reduce((a, i) => a + i.orders, 0)} pesanan selesai`],
            ["Siap dicairkan", `${count("siap")} dapur`, `jadwal: Senin ${dm(data.pay_day)}`],
            ["Ditahan", `${held.length} dapur`, held[0]?.hold_reason ?? "tidak ada"], ["Sudah dibayar", `${count("dibayar")} dapur`, "bukti terkirim ke PIC"]].map(([l, v, s]) => (
            <div key={l} className="rounded-[18px] border border-line bg-white p-5"><p className="text-[15px] text-muted">{l}</p><p className="font-heading mt-1 text-[30px] leading-none">{v}</p><p className="mt-2 truncate text-[14px] text-muted">{s}</p></div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_400px]">
          <div className="min-w-0 space-y-4">
            <div tabIndex={0} className="overflow-x-auto rounded-[18px] border border-line bg-white">
              {items.length === 0 ? <Empty title="Belum ada dapur" /> : (
                <table className="w-full min-w-[760px] text-left text-[15px]">
                  <thead className="border-b border-line text-[13px] text-muted"><tr><th className="px-5 py-3 font-semibold">Dapur</th><th className="px-3 py-3 text-right font-semibold">Pesanan selesai</th><th className="px-3 py-3 text-right font-semibold">Harga distributor</th><th className="px-3 py-3 text-right font-semibold">Refund ditanggung dapur</th><th className="py-3 pl-5 font-semibold">Hak dapur</th><th className="px-5 py-3 font-semibold">Status</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {items.map((r) => {
                      const [l, t] = pChip(r);
                      return (
                        <tr key={r.kitchen_id} onClick={() => setPick(r.kitchen_id)} className={cn("cursor-pointer hover:bg-bg", current?.kitchen_id === r.kitchen_id && "bg-[#faf8ff]")}>
                          <td className="px-5 py-3"><button type="button" className="text-left font-bold" onClick={() => setPick(r.kitchen_id)}>{r.name}</button></td>
                          <td className="px-3 py-3 text-right">{r.orders}</td><td className="px-3 py-3 text-right">{r.frosmart_margin != null ? rupiah(r.cost_value) : <PlaceholderChip>{HD}</PlaceholderChip>}</td>
                          <td className="px-3 py-3 text-right">{r.kitchen_refunds ? `−${rupiah(r.kitchen_refunds)}` : "Rp0"}</td>
                          <td className="whitespace-nowrap py-3 pl-5 font-bold">{r.kitchen_due != null ? rupiah(r.kitchen_due) : "—"}</td>
                          <td className="whitespace-nowrap px-5 py-3"><Chip tone={t}>{l}</Chip></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <p className="rounded-xl bg-yellow-soft px-4 py-3 text-[14px] text-yellow-ink"><span className="label-mono mr-2">Catatan</span>Potongan kerja sama mengikuti perjanjian tiap dapur dan diisi di menu Dapur mitra → Catatan kerja sama. Selama skema belum ditentukan, hak dapur tidak dihitung otomatis.</p>
            <section className="rounded-[18px] border border-line bg-white px-5 py-4">
              <h2 className="text-[17px] font-bold">Riwayat pencairan</h2>
              <ul className="mt-2 divide-y divide-line">{data.history.length ? data.history.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[15px]"><span className="num w-[110px] text-[13px] text-muted">{dm(h.paid_at)} {timeWIB(h.paid_at)}</span>
                  <b className="flex-1">{h.kitchen_name}</b><span className="text-[14px] text-muted">{dm(h.period_start)}–{dm(h.period_end)} · {rupiah(h.kitchen_due)}{h.paid_by_name ? ` · oleh ${h.paid_by_name}` : ""}</span>
                  {h.proof_upload_id ? <a href={`/api/v1/admin/uploads/${h.proof_upload_id}/url?redirect=1`} target="_blank" rel="noopener noreferrer" className="font-bold text-purple">Bukti</a> : null}</li>
              )) : <li className="py-3 text-[14px] text-muted">Belum ada pencairan.</li>}</ul>
            </section>
          </div>
          {current ? <PayoutPanel key={current.kitchen_id + data.period} r={current} data={data} onDone={refresh} /> : null}
        </div>
      </div>
    </>
  );
}

/* ---------- Laporan ---------- */

interface Report {
  range: string; from: string; to: string;
  summary: { paid_sum: number; paid_count: number; created: number; cancelled: number; waiting: number; rejected: number };
  avg_verify_minutes: number; reject_reasons: { reason: string; n: number }[]; daily: { day: string; total: number }[];
  statuses: Record<string, number>; cancel_reasons: Record<string, number>;
  per_kitchen: { id: string; name: string; orders: number; items: number; product_value: number; cost_value: number; items_without_cost: number; shipping_charged: number; courier_actual: number; charged_with_actual: number }[];
  recent: { order_no: string; total_transfer: number; paid_at: string; buyer_name: string; verified_by: string; dest_bank: string }[];
  kitchens: { id: string; name: string }[];
}

/** Admin-Laporan.jpg */
export function Reports({ canExport }: { canExport: boolean }) {
  const [range, setRange] = useState("7hari");
  const [kitchen, setKitchen] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const qs = new URLSearchParams({ range, kitchen, ...(range === "pilih" ? { from, to } : {}) });
  const { data, isLoading } = useQuery({ queryKey: ["reports", qs.toString()], queryFn: () => api<Report>(`/reports?${qs}`), placeholderData: keepPreviousData, enabled: range !== "pilih" || (!!from && !!to) });
  if (isLoading && !data) return <div className="p-8"><SkeletonList rows={6} /></div>;
  const max = Math.max(1, ...(data?.daily.map((d) => d.total) ?? [1]));
  const totals = data?.per_kitchen.reduce((a, k) => ({ orders: a.orders + k.orders, items: a.items + k.items, pv: a.pv + k.product_value, cv: a.cv + k.cost_value, nc: a.nc + k.items_without_cost, sc: a.sc + k.shipping_charged, ca: a.ca + k.courier_actual, cw: a.cw + k.charged_with_actual }), { orders: 0, items: 0, pv: 0, cv: 0, nc: 0, sc: 0, ca: 0, cw: 0 });
  const st = data?.statuses ?? {};
  const statusRows: [string, string, number][] = [["Selesai", "bg-ink", st.selesai ?? 0], ["Dikirim / diterima", "bg-ice-ink", st.dikirim ?? 0], ["Dikemas", "bg-purple", st.dikemas ?? 0], ["Menunggu bayar / verifikasi", "bg-yellow", st.menunggu ?? 0], ["Dibatalkan", "bg-warn", st.batal ?? 0]];
  const label = data ? `${dm(data.from)}${data.from !== data.to ? `–${dm(data.to)}` : ""} ${data.to.slice(0, 4)}` : "";
  return (
    <>
      <MobileTop back="/" title="Laporan & rekap" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-start gap-3">
          <div className="mr-auto"><h1 className="font-heading hidden text-[36px] leading-none lg:block">Laporan &amp; rekap</h1><p className="mt-1 text-[15px] text-muted">{label}</p></div>
          <div role="tablist" aria-label="Rentang" className="flex rounded-[14px] border border-line bg-white p-1">
            {[["hari", "Hari ini"], ["7hari", "7 hari"], ["bulan", "Bulan ini"], ["pilih", "Pilih tanggal"]].map(([k, l]) => (
              <button key={k} role="tab" type="button" aria-selected={range === k} onClick={() => setRange(k!)} className={cn("h-10 rounded-[10px] px-3.5 text-[15px] font-semibold", range === k ? "bg-ink text-white" : "text-ink/80")}>{l}</button>))}
          </div>
          <label className="sr-only" htmlFor="dapur-lap">Dapur</label>
          <select id="dapur-lap" value={kitchen} onChange={(e) => setKitchen(e.target.value)} className={sel}><option value="">Semua dapur</option>{data?.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
          {canExport ? <a href={`/api/v1/admin/reports/export.csv?${qs}`} className="inline-flex h-12 items-center rounded-[11px] border border-ink/80 bg-white px-4 font-bold hover:bg-bg">Unduh CSV</a> : null}
        </div>
        {range === "pilih" ? (
          <div className="mt-3 flex gap-3"><label className="text-[14px] font-bold">Dari<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={cn(inputClass, "mt-1 h-11")} /></label>
            <label className="text-[14px] font-bold">Sampai<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={cn(inputClass, "mt-1 h-11")} /></label></div>
        ) : null}
        {data ? (
          <>
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[["Transfer masuk", rupiahShort(data.summary.paid_sum), `${data.summary.paid_count} pembayaran terverifikasi`],
                ["Pesanan dibuat", String(data.summary.created), `${data.summary.created - data.summary.cancelled - data.summary.waiting} dibayar · ${data.summary.cancelled} batal · ${data.summary.waiting} menunggu`],
                ["Rata-rata verifikasi", `${data.avg_verify_minutes} mnt`, "dari bukti masuk ke diterima"],
                ["Bukti ditolak", String(data.summary.rejected), data.reject_reasons.map((r) => `${r.n} ${r.reason.toLowerCase()}`).join(" · ") || "—"]].map(([l, v, s]) => (
                <div key={l} className="rounded-[18px] border border-line bg-white p-5"><p className="text-[15px] text-muted">{l}</p><p className="font-heading mt-1 text-[32px] leading-none">{v}</p><p className="mt-2 truncate text-[14px] text-muted">{s}</p></div>))}
            </div>
            <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_340px]">
              <section className="rounded-[18px] border border-line bg-white p-5">
                <div className="flex justify-between"><h2 className="text-[17px] font-bold">Transfer masuk per hari</h2><span className="text-[13px] text-muted">juta rupiah · terverifikasi</span></div>
                <figure className="mt-4" aria-label="Grafik transfer masuk per hari">
                  <div className="flex h-[190px] items-end gap-2 border-b border-line">
                    {data.daily.map((d, i) => (
                      <div key={d.day} className="flex flex-1 flex-col items-center justify-end">
                        <span className="num mb-1 text-[12px] font-semibold">{d.total ? (d.total / 1e6).toFixed(1).replace(".", ",") : ""}</span>
                        <span className={cn("w-full max-w-[46px] rounded-t-md", i === data.daily.length - 1 ? "bg-purple" : "bg-[#cbb8f2]")} style={{ height: `${Math.max(2, (d.total / max) * 150)}px` }} title={`${dm(d.day)}: ${rupiah(d.total)}`} />
                      </div>))}
                  </div>
                  <div className="flex gap-2">{data.daily.map((d) => <span key={d.day} className="num flex-1 pt-2 text-center text-[12px] text-muted">{data.daily.length > 14 ? dm(d.day).split(" ")[0] : dm(d.day)}</span>)}</div>
                  <figcaption className="sr-only">{data.daily.map((d) => `${dm(d.day)} ${rupiah(d.total)}`).join(", ")}</figcaption>
                </figure>
              </section>
              <section className="rounded-[18px] border border-line bg-white p-5">
                <h2 className="text-[17px] font-bold">Status pesanan</h2>
                <ul className="mt-2 divide-y divide-line">{statusRows.map(([l, c, n]) => <li key={l} className="flex items-center gap-2.5 py-2 text-[15px]"><span aria-hidden className={cn("size-2.5 rounded-sm", c)} /><span className="flex-1">{l}</span><b>{n}</b></li>)}</ul>
                {Object.keys(data.cancel_reasons).length ? <p className="mt-2 text-[13px] text-muted">Alasan batal: {Object.entries(data.cancel_reasons).map(([r, n]) => `${n} ${r.toLowerCase() || "lainnya"}`).join(", ")}.</p> : null}
              </section>
            </div>
            <section tabIndex={0} className="mt-5 overflow-x-auto rounded-[18px] border border-line bg-white">
              <div className="flex justify-between px-5 py-4"><h2 className="text-[17px] font-bold">Rekap per dapur</h2><span className="text-[13px] text-muted">margin = penjualan − harga distributor · selisih = ongkir ditagih − biaya kurir aktual</span></div>
              <table className="w-full min-w-[760px] text-[15px]">
                <thead className="border-y border-line text-[13px] text-muted"><tr><th className="px-5 py-2.5 text-left font-semibold">Dapur</th><th className="py-2.5 text-right font-semibold">Pesanan</th><th className="py-2.5 text-right font-semibold">Item</th><th className="py-2.5 text-right font-semibold">Penjualan</th><th className="py-2.5 text-right font-semibold">Margin produk</th><th className="py-2.5 text-right font-semibold">Ongkir ditagih</th><th className="py-2.5 text-right font-semibold">Biaya kurir aktual</th><th className="px-5 py-2.5 text-right font-semibold">Selisih ongkir</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {data.per_kitchen.map((k) => { const diff = k.charged_with_actual - k.courier_actual; return (
                    <tr key={k.id}><td className="px-5 py-3 font-bold">{k.name}</td><td className="py-3 text-right">{k.orders}</td><td className="py-3 text-right">{k.items}</td><td className="py-3 text-right">{rupiah(k.product_value)}</td><td className="py-3 text-right">{k.items_without_cost ? <PlaceholderChip>{HD}</PlaceholderChip> : rupiah(k.product_value - k.cost_value)}</td><td className="py-3 text-right">{rupiah(k.shipping_charged)}</td><td className="py-3 text-right">{rupiah(k.courier_actual)}</td>
                      <td className={cn("px-5 py-3 text-right font-bold", diff >= 0 ? "text-success" : "text-danger")}>{diff >= 0 ? "+" : "−"}{rupiah(Math.abs(diff))}</td></tr>); })}
                  {totals ? <tr className="border-t-2 border-ink font-bold"><td className="px-5 py-3">Total</td><td className="py-3 text-right">{totals.orders}</td><td className="py-3 text-right">{totals.items}</td><td className="py-3 text-right">{rupiah(totals.pv)}</td><td className="py-3 text-right">{totals.nc ? "—" : rupiah(totals.pv - totals.cv)}</td><td className="py-3 text-right">{rupiah(totals.sc)}</td><td className="py-3 text-right">{rupiah(totals.ca)}</td>
                    <td className={cn("px-5 py-3 text-right", totals.cw - totals.ca >= 0 ? "text-success" : "text-danger")}>{totals.cw - totals.ca >= 0 ? "+" : "−"}{rupiah(Math.abs(totals.cw - totals.ca))}</td></tr> : null}
                </tbody>
              </table>
            </section>
            <section tabIndex={0} className="mt-5 overflow-x-auto rounded-[18px] border border-line bg-white">
              <div className="flex justify-between px-5 py-4"><h2 className="text-[17px] font-bold">Transfer masuk terbaru</h2><Link href="/verifikasi?status=diterima" className="font-bold text-purple">Lihat semua {data.summary.paid_count}</Link></div>
              {data.recent.length === 0 ? <p className="px-5 pb-5 text-muted">Belum ada transfer terverifikasi di rentang ini.</p> : (
                <table className="w-full min-w-[700px] text-[15px]">
                  <thead className="border-y border-line text-[13px] text-muted"><tr><th className="px-5 py-2.5 text-left font-semibold">Diverifikasi</th><th className="py-2.5 text-left font-semibold">Pesanan</th><th className="py-2.5 text-left font-semibold">Pembeli</th><th className="py-2.5 text-right font-semibold">Nominal</th><th className="py-2.5 pl-6 text-left font-semibold">Rekening</th><th className="px-5 py-2.5 text-left font-semibold">Oleh</th></tr></thead>
                  <tbody className="divide-y divide-line">{data.recent.map((t) => (
                    <tr key={t.order_no}><td className="num px-5 py-3 text-[14px] text-muted">{dm(t.paid_at)} {timeWIB(t.paid_at)}</td><td className="py-3"><Link href={`/pesanan/${t.order_no}`} className="num font-semibold text-purple">{t.order_no}</Link></td>
                      <td className="py-3">{t.buyer_name}</td><td className="py-3 text-right font-bold">{rupiah(t.total_transfer)}</td>
                      <td className="py-3 pl-6">{t.dest_bank ? (t.dest_bank.startsWith("[") ? <PlaceholderChip>{t.dest_bank.replace("NAMA ", "")}</PlaceholderChip> : t.dest_bank) : "—"}</td><td className="px-5 py-3">{t.verified_by || "—"}</td></tr>))}</tbody>
                </table>
              )}
            </section>
          </>
        ) : null}
      </div>
    </>
  );
}

/* ---------- Akun admin ---------- */

interface Accounts {
  items: { id: string; name: string; email: string; role: "owner" | "ops" | "catalog"; status: string; last_login_at: string | null; locked_until: string | null }[];
  activity: { id: number; action: string; entity: string; entity_id: string | null; after: Record<string, unknown> | null; at: string; admin_name: string }[];
  roles: { key: string; label: string; permissions: string[] }[];
  security: { lock_attempts: number; lock_minutes: number; idle_hours: number; totp_enabled: boolean };
}
const ROLE: Record<string, [string, string]> = { owner: ["Pemilik", "bg-purple-dark text-white"], ops: ["Admin operasional", "bg-purple-soft text-purple"], catalog: ["Admin katalog", "bg-ice text-ice-ink"] };
const PERMS: [string, string][] = [["dashboard", "Lihat dashboard & laporan"], ["verify_payment", "Verifikasi / tolak pembayaran"], ["shipments", "Atur kurir, resi, suhu & foto"], ["cancel_refund", "Batalkan pesanan & catat refund"],
  ["complaints", "Tangani komplain"], ["buyers_reviews", "Pembeli & moderasi ulasan"], ["products", "Kelola produk & stok"], ["kitchens", "Kelola dapur mitra & pengajuan"],
  ["payouts", "Pencairan dapur"], ["shipping_config", "Ongkir, area & jadwal"], ["bank_settings", "Ubah rekening & aturan pembayaran"], ["admin_accounts", "Kelola akun admin"], ["export_csv", "Unduh laporan CSV"]];

function activityText(a: Accounts["activity"][number]) {
  const id = a.entity_id ?? "";
  const after = (a.after ?? {}) as Record<string, string>;
  const m: Record<string, string> = {
    "payment.accept": `Menerima pembayaran ${id}`, "payment.reject": `Menolak bukti ${id}${after.reason ? ` · ${String(after.reason).toLowerCase()}` : ""}`, "payment.accept_undo": `Membatalkan penerimaan ${id}`,
    "shipment.update": `Memperbarui kiriman ${id}`, "order.cancel": `Membatalkan pesanan ${id}`, "order.note": `Menulis catatan di ${id}`,
    "complaint.decide": `Memutuskan komplain ${id}`, "refund.transfer": "Menandai refund ditransfer", "payout.pay": "Menandai pencairan dapur dibayar",
    "admin.invite": `Mengundang ${after.email ?? ""} sebagai ${ROLE[after.role ?? ""]?.[0] ?? after.role ?? ""}`, "admin.role": "Mengubah peran admin", "admin.nonaktif": "Menonaktifkan admin", "admin.aktif": "Mengaktifkan admin",
    "auth.login": "Masuk ke panel admin", "auth.logout": "Keluar", "product.create": `Menambah produk ${after.name ?? ""}`, "product.update": `Mengubah produk ${after.name ?? ""}`,
    "settings.payment": "Mengubah aturan pembayaran", "bank_account.update": "Mengubah rekening", "bank_account.create": "Menambah rekening", "report.export": "Mengunduh laporan CSV", "settings.auto_notify": "Mengubah notifikasi otomatis", "wa.pair": "Menautkan WhatsApp notifikasi", "wa.logout": "Memutuskan WhatsApp notifikasi",
  };
  return m[a.action] ?? `${a.action.replace(/[._]/g, " ")} ${id}`.trim();
}

/** Admin-Akun.jpg */
export function AdminAccounts({ meId }: { meId: string }) {
  const qc = useQueryClient();
  const fid = useId();
  const [filter, setFilter] = useState("");
  const { data } = useQuery({ queryKey: ["admins", filter], queryFn: () => api<Accounts>(`/admins${filter ? `?admin=${filter}` : ""}`), placeholderData: keepPreviousData });
  const [inv, setInv] = useState({ name: "", email: "", role: "ops" });
  const [roleFor, setRoleFor] = useState<Accounts["items"][number] | null>(null);
  const [deact, setDeact] = useState<Accounts["items"][number] | null>(null);
  const { save, errors, busy } = useSave();
  if (!data) return <div className="p-8"><SkeletonList rows={5} /></div>;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admins"] });
  const statusText = (a: Accounts["items"][number]) => a.status === "diundang" ? "Undangan terkirim · belum masuk" : a.status === "nonaktif" ? "Nonaktif"
    : a.locked_until && new Date(a.locked_until) > new Date() ? `Terkunci sampai ${timeWIB(a.locked_until)}` : `Aktif${a.last_login_at ? ` · login ${dm(a.last_login_at)} ${timeWIB(a.last_login_at)}` : ""}`;
  return (
    <>
      <MobileTop back="/lainnya" title="Akun admin" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <h1 className="font-heading hidden text-[36px] leading-none lg:block">Akun admin</h1>
        <p className="mt-2 text-[15px] text-muted">Hanya Pemilik yang bisa menambah admin, mengubah peran, dan mengubah rekening.</p>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-5">
            <section tabIndex={0} className="overflow-x-auto rounded-[18px] border border-line bg-white">
              <table className="w-full min-w-[640px] text-[15px]">
                <thead className="border-b border-line text-left text-[13px] text-muted"><tr><th className="px-5 py-3 font-semibold">Nama</th><th className="py-3 font-semibold">Peran</th><th className="py-3 font-semibold">Status</th><th className="px-5 py-3"><span className="sr-only">Aksi</span></th></tr></thead>
                <tbody className="divide-y divide-line">{data.items.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3"><span className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-full bg-purple-soft text-[13px] font-bold text-purple">{initials(a.name)}</span><span><b className="block">{a.name}</b><span className="text-[13px] text-muted">{a.email}</span></span></span></td>
                    <td className="py-3"><span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", ROLE[a.role]![1])}>{ROLE[a.role]![0]}</span></td>
                    <td className="py-3 text-[14px] text-muted">{statusText(a)}</td>
                    <td className="px-5 py-3 text-right text-[14px] font-bold">{a.role === "owner" || a.id === meId ? <span className="font-normal text-muted">tidak bisa diubah</span> : <>
                      <button type="button" onClick={() => setRoleFor(a)} className="mr-4 text-purple hover:underline">Ubah peran</button>
                      {a.status === "nonaktif" ? <button type="button" onClick={async () => { if (await save(`/admins/${a.id}`, "PATCH", { active: true }, "Admin diaktifkan")) refresh(); }} className="text-purple hover:underline">Aktifkan</button>
                        : <button type="button" onClick={() => setDeact(a)} className="text-danger hover:underline">Nonaktifkan</button>}</>}</td>
                  </tr>))}</tbody>
              </table>
            </section>
            <section tabIndex={0} className="overflow-x-auto rounded-[18px] border border-line bg-white">
              <h2 className="px-5 py-4 text-[17px] font-bold">Hak akses per peran</h2>
              <table className="w-full min-w-[560px] text-[15px]">
                <thead className="border-y border-line text-[13px] text-muted"><tr><th className="px-5 py-2.5 text-left font-semibold">Akses</th>{data.roles.map((r) => <th key={r.key} className="py-2.5 font-semibold">{r.label.replace("Admin ", "").replace(/^./, (c) => c.toUpperCase())}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">{PERMS.map(([p, l]) => (
                  <tr key={p}><td className="px-5 py-2.5">{l}</td>{data.roles.map((r) => <td key={r.key} className="py-2.5 text-center">{r.permissions.includes(p) ? <span className="inline-grid size-6 place-items-center rounded-full bg-success-soft text-success" aria-label="Boleh"><Check size={14} strokeWidth={3} /></span> : <span className="text-muted" aria-label="Tidak">—</span>}</td>)}</tr>))}</tbody>
              </table>
            </section>
            <section className="rounded-[18px] border border-line bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4"><h2 className="text-[17px] font-bold">Log aktivitas admin</h2>
                <label className="sr-only" htmlFor={`${fid}-f`}>Filter admin</label>
                <select id={`${fid}-f`} value={filter} onChange={(e) => setFilter(e.target.value)} className={cn(sel, "h-10")}><option value="">Semua admin</option>{data.items.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
              <ul className="divide-y divide-line border-t border-line">{data.activity.length ? data.activity.map((a) => (
                <li key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-5 py-2.5 text-[15px] sm:flex sm:gap-4"><span className="num shrink-0 text-[13px] leading-6 text-muted sm:w-[100px]">{dm(a.at)} {timeWIB(a.at)}</span><b className="min-w-0 truncate sm:w-[90px] sm:shrink-0">{a.admin_name}</b><span className="col-span-2 min-w-0 [overflow-wrap:anywhere] sm:col-span-1">{activityText(a)}</span></li>
              )) : <li className="px-5 py-3 text-muted">Belum ada aktivitas.</li>}</ul>
            </section>
          </div>
          <aside className="space-y-4">
            <section className="rounded-[18px] border border-line bg-white p-5">
              <h2 className="text-[17px] font-bold">Undang admin baru</h2>
              <div className="mt-3 space-y-3">
                <label className="block text-[14px] font-bold">Nama<input value={inv.name} placeholder="Nama panggilan" onChange={(e) => setInv({ ...inv, name: e.target.value })} className={cn(inputClass, "mt-1 h-11")} aria-invalid={!!errors.name} />{errors.name ? <span className="mt-1 block text-[13px] font-normal text-danger">{errors.name}</span> : null}</label>
                <label className="block text-[14px] font-bold">Email<input type="email" value={inv.email} placeholder="nama@frosmart.id" onChange={(e) => setInv({ ...inv, email: e.target.value })} className={cn(inputClass, "mt-1 h-11")} aria-invalid={!!errors.email} />{errors.email ? <span className="mt-1 block text-[13px] font-normal text-danger">{errors.email}</span> : null}</label>
                <label className="block text-[14px] font-bold">Peran<select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })} className={cn(inputClass, "mt-1 h-11")}><option value="ops">Admin operasional</option><option value="catalog">Admin katalog</option></select></label>
              </div>
              <p className="mt-3 text-[13px] text-muted">Link undangan dikirim ke email dan berlaku 48 jam. Admin baru membuat kata sandinya sendiri.</p>
              <Button block className="mt-3 h-12 rounded-xl" loading={busy} onClick={async () => { if (await save("/admins/invite", "POST", inv, `Undangan terkirim ke ${inv.email}`)) { setInv({ name: "", email: "", role: "ops" }); refresh(); } }}>Kirim undangan</Button>
            </section>
            <section className="rounded-[18px] border border-line bg-white p-5">
              <h2 className="text-[17px] font-bold">Keamanan</h2>
              <ul className="mt-2 divide-y divide-line">
                {[[`Kunci ${data.security.lock_minutes} menit setelah ${data.security.lock_attempts} gagal`, "Mencegah tebak kata sandi", true], ["Keluar otomatis", `Setelah ${data.security.idle_hours} jam tidak aktif`, true],
                  ["Verifikasi 2 langkah", data.security.totp_enabled ? "Kode lewat aplikasi autentikator" : "Disiapkan, belum diaktifkan", data.security.totp_enabled]].map(([t, d, on]) => (
                  <li key={String(t)} className="flex items-center gap-3 py-2.5"><span className="flex-1"><b className="block">{t}</b><span className="text-[13px] text-muted">{d}</span></span>
                    <span role="img" aria-label={on ? "Aktif" : "Nonaktif"} className={cn("relative h-[26px] w-[42px] rounded-full", on ? "bg-purple" : "bg-[#dcd8e3]")}><span className={cn("absolute left-0 top-[3px] size-5 rounded-full bg-white", on ? "translate-x-[19px]" : "translate-x-[3px]")} /></span></li>))}
              </ul>
              <p className="mt-2 text-[12px] text-muted">Aturan keamanan diatur lewat konfigurasi server.</p>
            </section>
          </aside>
        </div>
      </div>
      {roleFor ? (
        <Dialog open onClose={() => setRoleFor(null)} title={`Ubah peran ${roleFor.name}`} footer={<><Button variant="outline" onClick={() => setRoleFor(null)}>Batal</Button>
          <Button loading={busy} onClick={async () => { if (await save(`/admins/${roleFor.id}`, "PATCH", { role: roleFor.role }, "Peran diubah. Admin perlu masuk ulang.")) { setRoleFor(null); refresh(); } }}>Simpan</Button></>}>
          <fieldset className="space-y-2"><legend className="sr-only">Peran</legend>{(["ops", "catalog"] as const).map((r) => (
            <label key={r} className="flex items-center gap-2.5"><input type="radio" name={`${fid}-role`} checked={roleFor.role === r} onChange={() => setRoleFor({ ...roleFor, role: r })} className="accent-purple" />{ROLE[r]![0]}</label>))}</fieldset>
          <p className="mt-3 text-[13px] text-muted">Sesi admin ini diakhiri supaya hak akses baru langsung berlaku.</p>
        </Dialog>
      ) : null}
      <ConfirmDialog open={!!deact} onClose={() => setDeact(null)} tone="danger" loading={busy} confirmLabel="Ya, nonaktifkan" title={`Nonaktifkan ${deact?.name}?`}
        onConfirm={async () => { if (deact && (await save(`/admins/${deact.id}`, "PATCH", { active: false }, "Admin dinonaktifkan"))) refresh(); setDeact(null); }}>
        Admin ini langsung keluar dari semua perangkat dan tidak bisa masuk lagi sampai diaktifkan kembali. Riwayat aktivitasnya tetap tersimpan.
      </ConfirmDialog>
    </>
  );
}
