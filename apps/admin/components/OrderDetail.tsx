"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FileText } from "lucide-react";
import {
  Button, Chip, ConfirmDialog, Dialog, Empty, PlaceholderChip, SkeletonList, WaButton, cn, inputClass, rupiah, temp, useToast, type ChipTone,
} from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import type { AdminOrder, ShipmentView } from "@/lib/types";
import { MobileTop, useMe } from "./Shell";
import { logWa } from "./wa";

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function dm(iso: string) {
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000);
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}`;
}
const dmt = (iso: string) => `${dm(iso)} ${timeWIB(iso)}`;

export function orderChip(d: AdminOrder["order"]["display"]): [string, ChipTone] {
  switch (d.key) {
    case "bayar": return ["Menunggu pembayaran", "yellow"];
    case "verifikasi": return ["Menunggu verifikasi", "purple"];
    case "ditolak": return ["Bukti ditolak", "warn"];
    case "diterima": return ["Pembayaran diterima", "success"];
    case "dikemas": return ["Dikemas", "purple"];
    case "dikirim": return [`Dikirim · ${d.shipped_count ?? 1} dari ${d.ship_count ?? 1}`, "ice"];
    case "sampai": return ["Sampai", "success"];
    case "selesai": return ["Selesai", "neutral"];
  }
  return ["Dibatalkan", "warn"];
}

function shipChip(s: string): [string, ChipTone] {
  switch (s) {
    case "dikemas": return ["Dikemas", "purple"];
    case "dikirim": return ["Dikirim", "ice"];
    case "diterima": return ["Diterima", "success"];
    case "selesai": return ["Selesai", "neutral"];
    case "bermasalah": return ["Bermasalah", "warn"];
    case "dibatalkan": return ["Dibatalkan", "neutral"];
  }
  return ["Perlu pesan kurir", "yellow"];
}

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[150px_1fr] border-t border-line py-2.5 text-[15px]"><dt className="text-muted">{k}</dt><dd>{children}</dd></div>
);

const PROD: Record<string, string> = { menunggu: "Menunggu produksi", diproduksi: "Sedang diproduksi", selesai: "Produksi selesai" };
const CHECK: [string, string][] = [["beku", "Beku keras"], ["box", "Box berpendingin + ice gel"], ["segel", "Segel"], ["foto", "Foto segel"]];

/** Info dari portal penjual: pre-order, checklist kemas, kendala, catatan untuk dapur. */
function KitchenSide({ s, orderNo }: { s: ShipmentView; orderNo: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const k = s.kitchen;
  const [note, setNote] = useState(k?.note ?? "");
  const [busy, setBusy] = useState<"note" | "resolve" | null>(null);
  const [resolveOpen, setResolveOpen] = useState(false);
  if (!k) return null;
  const done = ["dikirim", "diterima", "selesai", "dibatalkan"].includes(s.status);
  const openIssue = k.issue && !k.issue_resolved_at;
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["order", orderNo] }); void qc.invalidateQueries({ queryKey: ["badges"] }); };
  const call = async (kind: "note" | "resolve") => {
    setBusy(kind);
    try {
      if (kind === "note") await api(`/shipments/${s.id}/kitchen-note`, { method: "PUT", body: { note } });
      else await api(`/shipments/${s.id}/issue/resolve`, { method: "POST" });
      toast({ title: kind === "note" ? "Catatan untuk dapur tersimpan" : "Kendala ditandai sudah ditangani" });
      setResolveOpen(false);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-3 space-y-2 rounded-xl bg-bg p-3 text-[14px]">
      <p className="label-mono text-muted">Dari portal penjual</p>
      {s.production_status ? <p><b>Pre-order:</b> {PROD[s.production_status]}{s.produce_by ? ` · target ${dmt(s.produce_by)}` : ""}</p> : null}
      <p className="flex flex-wrap gap-1.5">
        {CHECK.map(([key, l]) => <Chip key={key} tone={k.checklist[key] ? "success" : "neutral"}>{k.checklist[key] ? <Check size={13} aria-hidden className="mr-1 inline" /> : null}{l}<span className="sr-only">{k.checklist[key] ? " (sudah)" : " (belum)"}</span></Chip>)}
        {k.pack_temp_c != null ? <Chip tone="neutral"><span className="num">{String(k.pack_temp_c).replace("-", "−").replace(".", ",")} °C</span></Chip> : null}
      </p>
      {k.sealed_photo_url ? <a href={k.sealed_photo_url} target="_blank" rel="noopener noreferrer" className="font-bold text-purple hover:underline">Lihat foto segel dari dapur</a> : null}
      {k.issue ? (
        <div className={cn("rounded-lg px-3 py-2", openIssue ? "bg-warn-soft text-warn" : "bg-white text-muted")}>
          <b>Kendala dari dapur{k.issue_at ? ` · ${dmt(k.issue_at)}` : ""}:</b> {k.issue}{k.issue_resolved_at ? ` (ditangani ${dmt(k.issue_resolved_at)})` : ""}
          {openIssue ? <div className="mt-2"><Button size="sm" onClick={() => setResolveOpen(true)}>Tandai sudah ditangani</Button></div> : null}
        </div>
      ) : null}
      {!done ? (
        <div>
          <label htmlFor={`kn-${s.id}`} className="mb-1 block font-bold">Catatan untuk dapur</label>
          <div className="flex gap-2">
            <input id={`kn-${s.id}`} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Mis. kurir datang lebih awal, 10.30" className={cn(inputClass, "h-10")} />
            <Button size="sm" variant="outline" className="h-10" loading={busy === "note"} disabled={note === (k.note ?? "")} onClick={() => void call("note")}>Simpan</Button>
          </div>
        </div>
      ) : k.note ? <p><b>Catatan untuk dapur:</b> {k.note}</p> : null}
      <ConfirmDialog open={resolveOpen} onClose={() => setResolveOpen(false)} onConfirm={() => void call("resolve")} loading={busy === "resolve"}
        title="Kendala sudah ditangani?" confirmLabel="Ya, sudah ditangani">
        <p>Dapur mendapat notifikasi untuk melanjutkan kemas. Pastikan arahan ke dapur sudah disampaikan (catatan atau WA).</p>
      </ConfirmDialog>
    </div>
  );
}

function ShipCard({ s, orderNo }: { s: ShipmentView; orderNo: string }) {
  const [label, tone] = shipChip(s.status);
  const diff = s.courier_cost_actual != null ? s.shipping_charged - s.courier_cost_actual : null;
  return (
    <section aria-label={`Kiriman ${s.seq}`} className="rounded-[18px] border border-line bg-white px-5 py-4">
      <header className="flex flex-wrap items-center gap-2.5">
        <span className="label-mono text-purple">Kiriman {s.seq}</span>
        <h2 className="text-[17px] font-bold">{s.kitchen_name}</h2>
        <Chip tone={tone}>{label}</Chip>
        {s.kitchen_ready_at && (s.status === "menunggu_jadwal" || s.status === "dikemas") ? <Chip tone="success">Dapur siap dijemput {timeWIB(s.kitchen_ready_at)}</Chip> : null}
        <Link href={`/pesanan?pilih=${orderNo}/${s.seq}&tab=${s.status === "menunggu_jadwal" ? "perlu_kurir" : s.status === "bermasalah" ? "dikirim" : s.status}`}
          className="ml-auto hidden text-[15px] font-bold text-purple hover:underline lg:block">Ubah pengiriman</Link>
        <Link href={`/pesanan/${orderNo}/kiriman/${s.seq}`} className="ml-auto text-[15px] font-bold text-purple lg:hidden">Ubah</Link>
      </header>
      <ul className="mt-3 space-y-2">
        {s.items.map((it, i) => (
          <li key={i} className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- foto produk publik */}
            {it.image ? <img src={it.image} alt="" className="size-10 rounded-lg object-cover" /> : <span className="size-10 rounded-lg bg-line" />}
            <span className="flex-1">{it.name}{it.preorder_days ? <span className="ml-1.5 text-[13px] font-semibold text-purple">pre-order ±{it.preorder_days} hari</span> : null}</span><span className="num">{it.qty} ×</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3">
        <Row k="No. resi">{s.tracking_no ? (s.tracking_no.startsWith("[") ? <PlaceholderChip>{s.tracking_no}</PlaceholderChip> : <span className="font-mono font-semibold">{s.tracking_no}</span>) : <span className="text-muted">belum ada</span>}</Row>
        <Row k="Kurir">{s.courier_name ? `${s.courier_name}${s.courier_phone ? ` · 0${s.courier_phone.slice(2, 5)}-xxxx-${s.courier_phone.slice(-4)}` : ""}` : <span className="text-muted">belum ditentukan</span>}</Row>
        <Row k="Jadwal jemput">{s.pickup_at ? `${dmt(s.pickup_at)}${s.shipped_at ? ` (dijemput ${timeWIB(s.shipped_at)})` : ""}` : s.slot_time ? `Jadwal dapur ${s.slot_time}` : <span className="text-muted">belum diatur</span>}</Row>
        <Row k="Ongkir ditagih">{rupiah(s.shipping_charged)}</Row>
        <Row k="Biaya kurir aktual">{s.courier_cost_actual != null ? rupiah(s.courier_cost_actual) : <span className="text-muted">belum diisi</span>}</Row>
        <Row k="Selisih">{diff == null ? "—" : <b className={diff >= 0 ? "text-success" : "text-danger"}>{diff >= 0 ? "+" : "−"}{rupiah(Math.abs(diff))}</b>}</Row>
        <Row k="Log suhu">{s.temps.length ? <span className="num">{s.temps.map((t) => <span key={t.stage} className={cn(!t.safe && "font-bold text-danger")}>{timeWIB(t.at)} {temp(t.temp_c)}</span>).reduce<React.ReactNode[]>((a, el, i) => (i ? [...a, " · ", el] : [el]), [])}</span> : "—"}</Row>
        <Row k="Foto">{s.photos.length ? `${s.photos.length} foto · ${s.photos.map((p) => p.label.split(" · ").at(-1)).join(", ")}` : "—"}</Row>
        <Row k="Ice gel">{s.ice_gel_packs} pak (lama antar ±{Math.round(s.duration_minutes / 60 * 10) / 10} jam)</Row>
      </dl>
      <KitchenSide s={s} orderNo={orderNo} />
    </section>
  );
}

function CancelDialog({ d, open, onClose }: { d: AdminOrder; open: boolean; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [ack, setAck] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [wa, setWa] = useState<AdminOrder["wa_update"] | null>(null);
  const paid = d.order.payment_status === "dibayar";
  const moving = d.shipments.filter((s) => s.status === "dikirim").length;
  const submit = async () => {
    if (!reason) { setErr("Pilih alasan pembatalan."); return; }
    setBusy(true);
    try {
      const r = await api<{ wa: AdminOrder["wa_update"] }>(`/orders/${d.order.order_no}/cancel`, { method: "POST", body: { reason, refund_ack: ack } });
      setWa(r.wa);
      toast({ title: "Pesanan dibatalkan", description: paid ? `Refund ${rupiah(d.order.total_transfer)} tercatat. Transfer & unggah buktinya di menu Komplain & refund.` : "Stok dikembalikan ke dapur." });
      void qc.invalidateQueries({ queryKey: ["order", d.order.order_no] });
      void qc.invalidateQueries({ queryKey: ["badges"] });
    } catch (e) {
      setErr(e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : "Gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };
  if (wa) {
    return (
      <Dialog open={open} onClose={() => { setWa(null); onClose(); }} title="Kabari pembeli"
        footer={<><Button variant="outline" onClick={() => { setWa(null); onClose(); }}>Tutup</Button>
          <WaButton phone={wa.phone} text={wa.text} editable recipientName={d.buyer.name} onOpened={(t) => { logWa({ ...wa, text: t }); toast({ title: "WA dibuka" }); }}>Kirim kabar via WA</WaButton></>}>
        Pesanan sudah dibatalkan. Kabari {d.buyer.name} lewat WhatsApp (teks bisa diubah sebelum dikirim).
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onClose={onClose} title={`Batalkan ${d.order.order_no}?`}
      footer={<><Button variant="outline" onClick={onClose} disabled={busy}>Jangan batalkan</Button>
        <Button variant="danger" loading={busy} disabled={paid && !ack} onClick={submit}>Ya, batalkan pesanan</Button></>}>
      {paid ? (
        <p>Pembayaran sudah diterima. Membatalkan berarti dana <b>{rupiah(d.order.total_transfer)} harus dikembalikan</b> ke pembeli{moving ? ` dan kiriman ${d.shipments.filter((s) => s.status === "dikirim").map((s) => s.seq).join(" & ")} yang sedang diantar perlu ditarik` : ""}.</p>
      ) : <p>Pesanan belum dibayar. Stok dikembalikan ke dapur dan pembeli dikabari.</p>}
      <label htmlFor="alasan-batal" className="mb-1.5 mt-4 block text-[15px] font-bold">Alasan</label>
      <select id="alasan-batal" value={reason} onChange={(e) => { setReason(e.target.value); setErr(""); }} aria-invalid={!!err && !reason} className={cn(inputClass, "h-12")}>
        <option value="">Pilih alasan…</option>
        {d.cancel_reasons.map((r) => <option key={r}>{r}</option>)}
      </select>
      {paid ? (
        <label className="mt-4 flex cursor-pointer gap-3 text-[15px]">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1 size-[18px] shrink-0 accent-purple" />
          Saya akan mentransfer pengembalian dana dan mengunggah buktinya di pesanan ini.
        </label>
      ) : null}
      {err ? <p role="alert" className="mt-2 text-sm text-danger">{err}</p> : null}
    </Dialog>
  );
}

function Notes({ d }: { d: AdminOrder }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <section aria-labelledby="catatan-h" className="rounded-[18px] border border-line bg-white px-5 py-4">
      <h2 id="catatan-h" className="text-[17px] font-bold">Catatan internal</h2>
      <ul className="mt-3 space-y-2">
        {d.notes.map((n) => (
          <li key={n.id} className="rounded-xl bg-yellow-soft px-3.5 py-2.5">
            <p className="label-mono text-yellow-ink">{n.admin_name} · {dmt(n.created_at)}</p>
            <p className="mt-1 whitespace-pre-line text-[14px]">{n.body}</p>
          </li>
        ))}
      </ul>
      <label htmlFor="catatan-baru" className="sr-only">Tulis catatan</label>
      <textarea id="catatan-baru" rows={2} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="Tulis catatan (tidak terlihat pembeli)" className={cn(inputClass, "mt-3 h-auto py-2.5")} />
      <Button variant="outline" className="mt-2.5 border-line" loading={busy} disabled={!body.trim()} onClick={async () => {
        setBusy(true);
        try {
          await api(`/orders/${d.order.order_no}/notes`, { method: "POST", body: { body } });
          setBody("");
          await qc.invalidateQueries({ queryKey: ["order", d.order.order_no] });
          toast({ title: "Catatan tersimpan" });
        } catch (e) {
          toast({ tone: "error", title: "Catatan belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
        } finally { setBusy(false); }
      }}>Simpan catatan</Button>
    </section>
  );
}

/** Admin-DetailPesanan--tidak / --batalkan. */
export function OrderDetailAdmin({ orderNo }: { orderNo: string }) {
  const me = useMe();
  const toast = useToast();
  const [cancel, setCancel] = useState(false);
  const { data: d, isLoading, error } = useQuery({ queryKey: ["order", orderNo], queryFn: () => api<AdminOrder>(`/orders/${orderNo}`) });
  if (isLoading) return <div className="p-8"><SkeletonList rows={4} /></div>;
  if (error || !d) return <Empty className="m-8 rounded-2xl border border-line bg-white" title={`Tidak ada pesanan “${orderNo}”`} description={error instanceof ApiError ? error.message : ""} />;
  const o = d.order;
  const [chip, tone] = orderChip(o.display);
  const canCancel = me.permissions.includes("cancel_refund") && !["dibatalkan", "kadaluarsa"].includes(o.payment_status) &&
    !d.shipments.some((s) => ["diterima", "selesai"].includes(s.status));
  const proofMins = d.proof?.reviewed_at && d.proof.created_at ? Math.round((new Date(d.proof.reviewed_at).getTime() - new Date(d.proof.created_at).getTime()) / 60000) : null;
  const pendingShips = d.shipments.filter((s) => s.courier_cost_actual == null && s.status !== "dibatalkan").map((s) => `K${s.seq}`);
  return (
    <>
      <MobileTop back="/pesanan" title={o.order_no} />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <nav aria-label="Lokasi" className="hidden text-[14px] text-muted lg:block"><Link href="/pesanan" className="font-bold text-purple">Pesanan &amp; pengiriman</Link> / {o.order_no}</nav>
        <div className="flex flex-wrap items-center gap-3 sm:mt-2">
          <h1 className="font-heading hidden text-[34px] leading-none lg:block">{o.order_no}</h1>
          <Chip tone={tone}>{chip}</Chip>
          <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
            <WaButton phone={d.buyer.phone} text={d.wa_update.text} editable recipientName={d.buyer.name}
              onOpened={(t) => { logWa({ ...d.wa_update, text: t }); toast({ title: "WA dibuka" }); }}>Kirim update ke pembeli (WA)</WaButton>
            <Link href={`/label/${o.order_no}`} target="_blank" className="inline-flex h-11 items-center rounded-[11px] border border-line bg-white px-4 font-bold hover:bg-bg">Cetak label kiriman</Link>
            {canCancel ? <button type="button" onClick={() => setCancel(true)} className="h-11 rounded-[11px] border border-danger/40 bg-white px-4 font-bold text-danger hover:bg-danger-soft">Batalkan pesanan</button> : null}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-4">
            {o.cancelled_reason ? <p className="rounded-xl bg-warn-soft px-4 py-3 text-warn">Dibatalkan: {o.cancelled_reason}.{d.refunds.length ? ` Refund ${rupiah(d.refunds[0]!.amount)} · ${d.refunds[0]!.status === "ditransfer" ? "sudah ditransfer" : "menunggu transfer"}.` : ""}</p> : null}
            {d.shipments.map((s) => <ShipCard key={s.seq} s={s} orderNo={o.order_no} />)}
            <section aria-labelledby="riwayat-h" className="rounded-[18px] border border-line bg-white px-5 py-4">
              <h2 id="riwayat-h" className="mb-3 text-[17px] font-bold">Riwayat status &amp; aktivitas</h2>
              <ol className="relative">
                {d.events.map((e, i) => {
                  const last = i === d.events.length - 1;
                  const who = e.actor_type === "sistem" ? "Sistem" : e.actor_type === "pembeli" ? `${e.actor_name.split(" ")[0]} (pembeli)` : e.actor_name || "Admin";
                  return (
                    <li key={e.id} className={cn("relative pl-6", !last && "pb-4")}>
                      {!last ? <span aria-hidden className="absolute bottom-0 left-[5px] top-3.5 border-l-2 border-dashed border-[#cfcbd8]" /> : null}
                      <span aria-hidden className={cn("absolute left-0 top-1 size-3 rounded-full", last ? "bg-purple" : "bg-[#cfcbd8]")} />
                      <p className="text-[13px]"><span className="num text-muted">{dmt(e.at)}</span> <b className="text-purple">{who}</b></p>
                      <p className="text-[15px]">{e.message}</p>
                    </li>
                  );
                })}
              </ol>
            </section>
          </div>
          <aside className="space-y-4">
            <section className="rounded-[18px] border border-line bg-white px-5 py-4">
              <h2 className="pb-2 text-[17px] font-bold">Pembeli</h2>
              <dl className="[&>div]:grid-cols-[110px_1fr]">
                <Row k="Nama"><b>{d.buyer.name}</b></Row>
                <Row k="WhatsApp">{d.buyer.phone_masked} · <a href={`https://wa.me/${d.buyer.phone}`} target="_blank" rel="noopener noreferrer" className="font-bold text-purple">Chat</a></Row>
                <Row k="Email">{d.buyer.email ?? "—"}</Row>
                <Row k="Alamat">{d.address.address}, {d.address.city} {d.address.postal_code}{d.address.courier_note ? <span className="block text-[13px] text-muted">Catatan: {d.address.courier_note}</span> : null}</Row>
                <Row k="Riwayat">{d.buyer.orders} pesanan · {d.buyer.cancelled} dibatalkan · pembeli sejak {d.buyer.since}</Row>
              </dl>
            </section>
            <section className="rounded-[18px] border border-line bg-white px-5 py-4">
              <div className="flex items-center justify-between pb-2"><h2 className="text-[17px] font-bold">Pembayaran</h2>
                {o.paid_at ? <Chip tone="success">Terverifikasi</Chip> : null}</div>
              <dl className="[&>div]:grid-cols-[110px_1fr]">
                <Row k="Tagihan"><b>{rupiah(o.total_transfer)}</b> (produk {rupiah(o.subtotal).replace("Rp", "")} + ongkir {rupiah(o.shipping_total).replace("Rp", "")}{o.unique_code ? ` + kode ${o.unique_code}` : ""})</Row>
                {d.proof ? <>
                  <Row k="Dana masuk">{rupiah(d.proof.amount)}{d.proof.amount === o.total_transfer ? " · cocok dengan tagihan" : ` · selisih ${rupiah(d.proof.amount - o.total_transfer)}`}</Row>
                  <Row k="Rekening tujuan">{d.proof.dest_bank ? (d.proof.dest_bank.startsWith("[") ? <PlaceholderChip>{d.proof.dest_bank.replace("NAMA ", "")}</PlaceholderChip> : d.proof.dest_bank) : "—"}</Row>
                  <Row k="Dari">{d.proof.sender_bank} a.n. {d.proof.sender_name}</Row>
                  {o.verified_by ? <Row k="Diverifikasi">{o.verified_by}{o.paid_at ? ` · ${dmt(o.paid_at)}` : ""}{proofMins != null ? ` (${proofMins} mnt setelah bukti)` : ""}</Row> : null}
                </> : null}
              </dl>
              {d.proof ? (
                <div className="mt-3 flex items-center gap-3 rounded-xl bg-bg p-3">
                  <span className="grid h-16 w-12 shrink-0 place-items-center overflow-hidden rounded-md border border-line bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element -- presigned */}
                    {d.proof.is_pdf || !d.proof.url ? <FileText size={18} className="text-muted" aria-hidden /> : <img src={d.proof.url} alt="" className="size-full object-cover object-top" />}
                  </span>
                  <div className="min-w-0 flex-1"><p className="font-bold">bukti-transfer.{d.proof.is_pdf ? "pdf" : "jpg"}</p>
                    <p className="text-[13px] text-muted">{Math.max(1, Math.round(d.proof.size_bytes / 1024))} KB · diunggah {timeWIB(d.proof.created_at)}</p></div>
                  {d.proof.url ? <a href={d.proof.url} target="_blank" rel="noopener noreferrer" className="font-bold text-purple">Buka</a> : null}
                </div>
              ) : null}
            </section>
            <section className="rounded-[18px] border border-line bg-white px-5 py-4">
              <h2 className="pb-2 text-[17px] font-bold">Ringkasan uang</h2>
              <dl className="[&>div]:grid-cols-[150px_1fr]">
                <Row k="Nilai produk">{rupiah(o.subtotal)}</Row>
                <Row k="Ongkir ditagih">{rupiah(o.shipping_total)}</Row>
                <Row k="Biaya kurir aktual">{o.courier_cost_actual ? rupiah(o.courier_cost_actual) : "—"}{pendingShips.length && o.courier_cost_actual ? ` (${pendingShips.join(", ")} belum)` : ""}</Row>
                <Row k="Kode unik">Rp{o.unique_code}</Row>
                <Row k="Pencairan ke dapur">{o.completed_at ? "masuk periode pencairan minggu ini" : "dicatat saat pesanan Selesai"}</Row>
              </dl>
            </section>
            <Notes d={d} />
          </aside>
        </div>
      </div>
      {cancel ? <CancelDialog d={d} open={cancel} onClose={() => setCancel(false)} /> : null}
    </>
  );
}
