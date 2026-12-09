"use client";

import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button, Chip, ConfirmDialog, Dialog, PlaceholderChip, SkeletonList, UploadError, WaButton, cn, inputClass, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import type { WaDraft } from "@/lib/types";
import { uploadAdmin } from "@/lib/upload";
import { useSave } from "@/lib/useSave";
import { logWa } from "./wa";

interface Req {
  id: string; request_no: string; amount: number; status: "diajukan" | "dibayar" | "ditolak"; requested_at: string; paid_at: string | null; reject_reason: string | null;
  bank_snapshot: { bank?: string; account_no?: string; account_name?: string } | null;
  kitchen_id: string; kitchen_name: string; pic_name: string; pic_phone: string; requested_by_name: string; paid_by_name: string;
}

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${timeWIB(iso)}`; };
/** Batas proses 1×24 jam kerja (perkiraan: +24 jam). */
const overdue = (iso: string) => Date.now() - new Date(iso).getTime() > 24 * 3600_000;

function ReqCard({ r, onDone }: { r: Req; onDone: () => void }) {
  const fid = useId();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [proof, setProof] = useState<{ id: string; name: string } | null>(null);
  const [upErr, setUpErr] = useState<{ name: string; reason: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [wa, setWa] = useState<WaDraft | null>(null);
  const { save, errors, busy } = useSave();
  const b = r.bank_snapshot ?? {};
  const bank = [b.bank, b.account_no, b.account_name].filter(Boolean).join(" · ");
  const pick = async (f?: File) => {
    if (!f) return;
    setUpErr(null); setUploading(true);
    try { const u = await uploadAdmin(f, "payout_proof", { pdf: true }); setProof({ id: u.upload_id, name: f.name }); }
    catch (e) { setUpErr({ name: f.name, reason: e instanceof ApiError ? e.message : "Unggahan gagal." }); }
    finally { setUploading(false); }
  };
  const late = r.status === "diajukan" && overdue(r.requested_at);
  return (
    <li className="rounded-[18px] border border-line bg-white p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 text-[17px] font-bold">{r.kitchen_name} <span className="num ml-1 text-[14px] font-semibold text-muted">{r.request_no}</span></h3>
        {r.status === "diajukan" ? <Chip tone={late ? "warn" : "yellow"}>{late ? "Lewat 1×24 jam" : "Menunggu transfer"}</Chip>
          : r.status === "dibayar" ? <Chip tone="success">Dibayar {r.paid_at ? dmt(r.paid_at) : ""}</Chip> : <Chip tone="neutral">Ditolak</Chip>}
      </div>
      <dl className="mt-3 text-[15px]">
        {([
          ["Nominal", <b key="a" className="num text-[18px]">{rupiah(r.amount)}</b>],
          ["Diajukan", `${dmt(r.requested_at)}${r.requested_by_name ? ` oleh ${r.requested_by_name}` : ""}`],
          ["Rekening tujuan", bank ? <span key="b" className="font-mono">{bank}</span> : <PlaceholderChip key="b">[BANK · NO. REKENING · A.N.]</PlaceholderChip>],
          ...(r.status === "dibayar" && r.paid_by_name ? [["Dibayar oleh", r.paid_by_name] as [string, React.ReactNode]] : []),
          ...(r.reject_reason ? [["Alasan ditolak", r.reject_reason] as [string, React.ReactNode]] : []),
        ] as [string, React.ReactNode][]).map(([k, v]) => <div key={k} className="grid grid-cols-[140px_1fr] border-t border-line py-2"><dt className="text-muted">{k}</dt><dd className="[overflow-wrap:anywhere]">{v}</dd></div>)}
      </dl>
      {r.status === "dibayar" ? (
        <button type="button" className="mt-1 text-[14px] font-bold text-purple hover:underline" onClick={async () => {
          try { const { url } = await api<{ url: string }>(`/payout-requests/${r.id}/proof`); window.open(url, "_blank", "noopener"); }
          catch (e) { toast({ tone: "error", title: "Bukti belum bisa dibuka", description: e instanceof ApiError ? e.message : "Coba lagi." }); }
        }}>Lihat bukti transfer</button>
      ) : null}
      {r.status === "diajukan" ? (
        <div className="mt-3 space-y-3">
          <p className="rounded-xl bg-ice px-3.5 py-2.5 text-[14px] text-ice-ink">Transfer manual dari rekening Frosmart ke rekening di atas, lalu unggah buktinya. Saldo dapur sudah dikunci untuk pengajuan ini.</p>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
          <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()}
            className={cn("flex w-full items-center gap-3 rounded-2xl border border-dashed bg-[#fffdf6] px-4 py-3 text-left", errors.proof ? "border-danger" : "border-[#d9cf9f]")}>
            <span className="grid size-10 place-items-center rounded-xl bg-purple-soft font-bold text-purple">{proof ? <Check size={18} aria-hidden /> : "+"}</span>
            <span><b className="block">{uploading ? "Mengunggah…" : proof ? proof.name : "Bukti transfer ke dapur"}</b><span className="text-[13px] text-muted">Tampil di portal penjual dapur</span></span>
          </button>
          {errors.proof ? <p className="text-[13px] text-danger">{errors.proof}</p> : null}
          {upErr ? <UploadError fileName={upErr.name} reason={upErr.reason} onPickAgain={() => fileRef.current?.click()} /> : null}
          <label className="flex items-center gap-2.5 text-[14px]"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-[18px] accent-purple" />Dana sudah ditransfer dan mutasi keluar sudah dicek</label>
          <div className="grid grid-cols-[auto_1fr] gap-2.5">
            <Button variant="outline" className="h-12 border-line" onClick={() => setRejecting(true)}>Tolak</Button>
            <Button className="h-12" disabled={!proof || !checked} onClick={() => setConfirm(true)}>Tandai sudah dibayar</Button>
          </div>
        </div>
      ) : null}
      {wa ? <div className="mt-3"><WaButton phone={wa.phone} text={wa.text} editable recipientName={r.pic_name}
        onOpened={(t) => { logWa({ template_key: "pencairan_dibayar", phone: wa.phone, text: t, entity: "kitchen", entity_id: r.kitchen_id }); toast({ title: "WA dibuka" }); }}>Kabari PIC via WA</WaButton></div> : null}

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} loading={busy} title={`Tandai ${rupiah(r.amount)} sudah dibayar ke ${r.kitchen_name}?`}
        confirmLabel="Ya, sudah dibayar" requireCheck="Saya sudah cek mutasi keluar"
        onConfirm={async () => {
          const res = await save<{ wa: { phone: string; text: string } }>(`/payout-requests/${r.id}/pay`, "POST", { proof_upload_id: proof?.id, mutation_checked: checked }, "Pencairan ditandai dibayar");
          setConfirm(false);
          if (res) { setWa({ template_key: "pencairan_dibayar", entity: "kitchen", entity_id: r.kitchen_id, ...res.wa }); onDone(); }
        }}>
        Dapur mendapat notifikasi di portal beserta bukti transfer. Setelah itu kamu bisa mengabari PIC lewat WhatsApp.
      </ConfirmDialog>
      <Dialog open={rejecting} onClose={() => setRejecting(false)} title={`Tolak pengajuan ${r.request_no}?`}
        footer={<><Button variant="outline" onClick={() => setRejecting(false)}>Batal</Button>
          <Button variant="danger" loading={busy} onClick={async () => { if (await save(`/payout-requests/${r.id}/reject`, "POST", { reason }, "Pengajuan ditolak")) { setRejecting(false); onDone(); } }}>Tolak pengajuan</Button></>}>
        <p className="mb-3 text-[14px] text-muted">Saldo kembali bisa diajukan dapur. Alasan tampil di portal penjual.</p>
        <label htmlFor={`${fid}-r`} className="mb-1 block text-[14px] font-bold">Alasan</label>
        <input id={`${fid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mis. nama rekening tidak sesuai perjanjian" className={cn(inputClass, "h-11")} aria-invalid={!!errors.reason || undefined} />
        {errors.reason ? <p className="mt-1 text-[13px] text-danger">{errors.reason}</p> : null}
      </Dialog>
    </li>
  );
}

/** Pengajuan pencairan dari portal penjual (min. Rp100.000, diproses 1×24 jam kerja). */
export function PayoutRequests() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"" | "riwayat">("");
  const { data, isLoading } = useQuery({ queryKey: ["payout-requests", tab], queryFn: () => api<{ items: Req[] }>(`/payout-requests${tab ? "?status=riwayat" : ""}`) });
  const refresh = () => void qc.invalidateQueries({ queryKey: ["payout-requests"] });
  return (
    <section aria-labelledby="pr-h" className="mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="pr-h" className="text-[19px] font-bold">Pengajuan dari dapur</h2>
        <div role="tablist" aria-label="Status pengajuan" className="inline-flex rounded-xl border border-line bg-white p-1">
          {([["", "Menunggu"], ["riwayat", "Riwayat"]] as const).map(([v, l]) => (
            <button key={v} role="tab" type="button" aria-selected={tab === v} onClick={() => setTab(v)}
              className={cn("h-9 rounded-lg px-4 text-[14px] font-bold", tab === v ? "bg-purple text-white" : "text-muted hover:text-ink")}>{l}</button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-[14px] text-muted">Dapur mengajukan sendiri dari portal penjual: minimal Rp100.000, satu pengajuan aktif per dapur, diproses dalam 1×24 jam kerja.</p>
      {isLoading ? <div className="mt-3 rounded-[18px] border border-line bg-white p-5"><SkeletonList rows={2} /></div>
        : !data?.items.length ? <p className="mt-3 rounded-[18px] border border-dashed border-line bg-white px-5 py-4 text-[15px] text-muted">{tab ? "Belum ada riwayat pengajuan." : "Tidak ada pengajuan yang menunggu."}</p>
        : <ul className="mt-3 grid gap-4 lg:grid-cols-2">{data.items.map((r) => <ReqCard key={r.id} r={r} onDone={refresh} />)}</ul>}
    </section>
  );
}
