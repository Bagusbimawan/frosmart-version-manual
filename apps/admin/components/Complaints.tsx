"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Search } from "lucide-react";
import {
  Button, Chip, ConfirmDialog, Empty, PlaceholderChip, SkeletonList, UploadError, WaButton, cn, inputClass, rupiah, useToast,
} from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { minutesText, timeWIB } from "@/lib/format";
import type { ComplaintDetail, ComplaintList, ComplaintRow, ComplaintStatus, RefundDetail, WaDraft } from "@/lib/types";
import { uploadAdmin } from "@/lib/upload";
import { MobileTop } from "./Shell";
import { logWa } from "./wa";

const TABS: [ComplaintStatus, string][] = [["baru", "Baru"], ["diproses", "Diproses"], ["selesai", "Selesai"], ["ditolak", "Ditolak"]];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dm = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}`; };
const shortNo = (no: string) => no.replace(/^KMP-\d{6}-/, "KMP-");
const shortName = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1]![0]}.` : n; };
const digits = (s: string) => s.replace(/\D/g, "");
const dotted = (s: string) => digits(s).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const DECISIONS: [string, string, (d: ComplaintDetail) => string][] = [
  ["refund_penuh", "Refund penuh", (d) => `${rupiah(d.full_amount)} ke rekening pembeli`],
  ["refund_sebagian", "Refund sebagian", () => "Isi nominal sendiri"],
  ["kirim_ulang", "Kirim ulang", () => "Dapur siapkan ulang, ongkir ditanggung"],
  ["tolak", "Tolak", () => "Wajib isi alasan"],
];

function dueText(r: ComplaintRow) {
  if (r.status === "diproses") return [r.refund_status === "menunggu" ? "refund diproses" : r.decision === "kirim_ulang" ? "kirim ulang" : "diproses", "text-purple"] as const;
  if (r.status !== "baru") return [dm(r.created_at), "text-muted"] as const;
  const m = Math.round((new Date(r.due_at).getTime() - Date.now()) / 60000);
  if (m <= 0) return ["lewat batas", "text-danger"] as const;
  return [`sisa ${m >= 60 ? `${Math.floor(m / 60)} jam` : `${m} mnt`}`, m < 12 * 60 ? "text-danger" : "text-warn"] as const;
}

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 border-t border-line py-2.5 text-[15px] @md:grid-cols-[140px_minmax(0,1fr)]"><dt className="text-muted">{k}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd></div>
);

function PH({ v, ph }: { v?: string | null; ph: string }) {
  return v ? (v.startsWith("[") ? <PlaceholderChip>{v}</PlaceholderChip> : <>{v}</>) : <PlaceholderChip>{ph}</PlaceholderChip>;
}

/** Form transfer refund (komplain atau pembatalan). */
function RefundForm({ refundId, amount: initial, toAccount, buyerName, banks, onBack, onDone }: {
  refundId: string; amount: number; toAccount: { bank?: string | null; account_no?: string | null; account_name?: string | null }; buyerName: string;
  banks: ComplaintDetail["banks"]; onBack?: () => void; onDone: (wa: WaDraft) => void;
}) {
  const id = useId();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [amount, setAmount] = useState(dotted(String(initial)));
  const [from, setFrom] = useState<number>(banks[0]?.id ?? 0);
  const [proof, setProof] = useState<{ id: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [upErr, setUpErr] = useState<{ name: string; reason: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const pick = async (f?: File) => {
    if (!f) return;
    setUpErr(null);
    setUploading(true);
    try {
      const u = await uploadAdmin(f, "refund_proof", { pdf: true });
      setProof({ id: u.upload_id, name: f.name });
    } catch (e) {
      setUpErr({ name: f.name, reason: e instanceof ApiError ? e.message : "Unggahan gagal." });
    } finally {
      setUploading(false);
    }
  };
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ wa: WaDraft }>(`/refunds/${refundId}/transfer`, { method: "POST", body: { amount: Number(digits(amount)), from_bank_id: from, proof_upload_id: proof?.id, mutation_checked: checked } });
      setConfirm(false);
      toast({ title: "Refund ditandai selesai", description: `Kabari ${buyerName} lewat tombol WA.` });
      onDone(r.wa);
    } catch (e) {
      setConfirm(false);
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
      else toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const bank = banks.find((b) => b.id === from);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2">
        <div>
          <label htmlFor={`${id}-a`} className="mb-1.5 block text-[15px] font-bold">Nominal refund</label>
          <input id={`${id}-a`} inputMode="numeric" value={amount} onChange={(e) => setAmount(dotted(e.target.value))} className={cn(inputClass, "num h-12")} aria-invalid={!!errors.amount} />
          {errors.amount ? <p className="mt-1.5 text-sm text-danger">{errors.amount}</p> : null}
        </div>
        <div>
          <p className="mb-1.5 text-[15px] font-bold">Rekening pembeli</p>
          <div className="flex min-h-12 flex-wrap items-center gap-2 rounded-[11px] border border-line bg-bg px-3.5 py-2 text-[15px]">
            <b><PH v={toAccount.bank} ph="[BANK PEMBELI]" /></b><PH v={toAccount.account_no} ph="[NO. REKENING PEMBELI]" />
            <span className="text-muted">a.n. {toAccount.account_name || buyerName}</span>
          </div>
          <p className="mt-1.5 text-[13px] text-muted">Dari profil pembeli. Konfirmasi lewat WA bila ragu.</p>
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-f`} className="mb-1.5 block text-[15px] font-bold">Transfer dari</label>
        {banks.length > 1 ? (
          <select id={`${id}-f`} value={from} onChange={(e) => setFrom(Number(e.target.value))} className={cn(inputClass, "h-12")}>
            {banks.map((b) => <option key={b.id} value={b.id}>{b.bank} · {b.account_no}</option>)}
          </select>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-2 rounded-[11px] border border-line bg-bg px-3.5 py-2.5"><PH v={bank?.bank} ph="[NAMA BANK]" /><PH v={bank?.account_no} ph="[NOMOR REKENING]" /></div>
      </div>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
      <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
        className={cn("flex w-full items-center gap-4 rounded-2xl border border-dashed bg-[#fffdf6] px-5 py-4 text-left", errors.proof_upload_id ? "border-danger" : "border-[#d9cf9f]")}>
        <span className="grid size-11 place-items-center rounded-xl bg-purple-soft text-[20px] font-bold text-purple">{proof ? <Check size={20} aria-hidden /> : "+"}</span>
        <span><b className="block text-[16px]">{uploading ? "Mengunggah…" : proof ? proof.name : "Unggah bukti transfer refund"}</b>
          <span className="text-[13px] text-muted">{proof ? "Klik untuk ganti" : "JPG/PNG/PDF maks. 5 MB · dikirim ke pembeli"}</span></span>
      </button>
      {errors.proof_upload_id ? <p className="text-sm text-danger">{errors.proof_upload_id}</p> : null}
      {upErr ? <UploadError fileName={upErr.name} reason={upErr.reason} onPickAgain={() => fileRef.current?.click()} /> : null}
      <label className="flex cursor-pointer items-center gap-2.5 text-[15px]">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-[18px] accent-purple" />
        Dana sudah ditransfer dan mutasi keluar sudah dicek
      </label>
      {errors.mutation_checked ? <p className="text-sm text-danger">{errors.mutation_checked}</p> : null}
      <div className="flex flex-wrap justify-end gap-3">
        {onBack ? <Button variant="outline" className="h-12 border-line" onClick={onBack}>Kembali ke keputusan</Button> : null}
        <Button className="h-12 px-5" disabled={!checked || !proof} onClick={() => setConfirm(true)}>Tandai refund selesai &amp; kabari pembeli</Button>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={submit} loading={busy} confirmLabel="Ya, refund selesai"
        title={`Refund ${rupiah(Number(digits(amount)))} sudah ditransfer?`} requireCheck="Saya sudah cek mutasi keluar">
        Pembeli dapat notifikasi bahwa refund sudah ditransfer. Pastikan dana benar-benar sudah keluar dari {bank ? <PH v={bank.bank} ph="[NAMA BANK]" /> : "rekening Frosmart"}.
      </ConfirmDialog>
    </div>
  );
}

function Decision({ d, onDone }: { d: ComplaintDetail; onDone: (wa: WaDraft) => void }) {
  const id = useId();
  const toast = useToast();
  const [decision, setDecision] = useState("refund_penuh");
  const [amount, setAmount] = useState("");
  const [liable, setLiable] = useState(d.shipment.hot_in_transit ? "mitra_logistik" : "dapur");
  const [cause, setCause] = useState(d.shipment.hot_in_transit ? "Pengiriman terlambat" : "");
  const [msg, setMsg] = useState(d.suggest_message);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = await api<{ wa: WaDraft }>(`/complaints/${d.complaint.no}/decide`, { method: "POST", body: { decision, amount: Number(digits(amount)) || 0, liable_party: liable, cause, message: msg } });
      setConfirm(false);
      toast({ title: "Keputusan tersimpan", description: decision.startsWith("refund") ? "Lanjut transfer refund dan unggah buktinya." : "Kabari pembeli lewat WA." });
      onDone(r.wa);
    } catch (e) {
      setConfirm(false);
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
      else toast({ tone: "error", title: "Keputusan belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const label = decision === "refund_penuh" || decision === "refund_sebagian" ? "Setujui refund & lanjut transfer" : decision === "kirim_ulang" ? "Setujui kirim ulang" : "Tolak laporan";
  return (
    <div className="space-y-4">
      <h3 className="text-[17px] font-bold">Keputusan</h3>
      <div role="radiogroup" aria-label="Keputusan" className="grid grid-cols-1 gap-3 @lg:grid-cols-2 @4xl:grid-cols-4">
        {DECISIONS.map(([k, l, sub]) => (
          <label key={k} className={cn("flex cursor-pointer gap-2.5 rounded-2xl border p-3.5", decision === k ? "border-2 border-purple bg-[#fbfaff] p-[13px]" : "border-line")}>
            <input type="radio" name={`${id}-d`} checked={decision === k} onChange={() => setDecision(k)} className="mt-1 accent-purple" />
            <span><b className="block">{l}</b><span className="text-[13px] text-muted">{sub(d)}</span></span>
          </label>
        ))}
      </div>
      {decision === "refund_sebagian" ? (
        <div className="max-w-[260px]">
          <label htmlFor={`${id}-a`} className="mb-1.5 block text-[15px] font-bold">Nominal refund (maks. {rupiah(d.full_amount)})</label>
          <input id={`${id}-a`} inputMode="numeric" value={amount} onChange={(e) => setAmount(dotted(e.target.value))} className={cn(inputClass, "num h-12")} aria-invalid={!!errors.amount} />
          {errors.amount ? <p className="mt-1.5 text-sm text-danger">{errors.amount}</p> : null}
        </div>
      ) : null}
      {decision !== "tolak" ? (
        <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2">
          <div>
            <label htmlFor={`${id}-l`} className="mb-1.5 block text-[15px] font-bold">Biaya ditanggung</label>
            <select id={`${id}-l`} value={liable} onChange={(e) => setLiable(e.target.value)} className={cn(inputClass.replace("w-full ", ""), "h-12 w-auto pr-9")}>
              {Object.entries(d.liable_parties).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <p className="mt-1.5 text-[13px] text-muted">Menentukan apakah refund dipotong dari pencairan dapur.</p>
          </div>
          <div>
            <label htmlFor={`${id}-c`} className="mb-1.5 block text-[15px] font-bold">Kategori penyebab</label>
            <select id={`${id}-c`} value={cause} onChange={(e) => setCause(e.target.value)} className={cn(inputClass.replace("w-full ", ""), "h-12 w-auto pr-9")}>
              <option value="">Pilih penyebab…</option>
              {d.causes.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
        </div>
      ) : null}
      <div>
        <label htmlFor={`${id}-m`} className="mb-1.5 block text-[15px] font-bold">Pesan ke pembeli (WhatsApp)</label>
        <textarea id={`${id}-m`} rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} className={cn(inputClass, "h-auto py-2.5")} aria-invalid={!!errors.message} />
        {errors.message ? <p className="mt-1.5 text-sm text-danger">{errors.message}</p> : null}
      </div>
      <div className="flex justify-end gap-3">
        <Button className={cn("h-12 px-5", decision === "tolak" && "bg-danger hover:bg-[#93190f]")} onClick={() => setConfirm(true)}>{label}</Button>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={submit} loading={busy} confirmLabel="Ya, simpan keputusan" tone={decision === "tolak" ? "danger" : "primary"}
        title={decision === "tolak" ? `Tolak laporan ${shortNo(d.complaint.no)}?` : decision === "kirim_ulang" ? "Setujui kirim ulang?" : `Setujui refund ${rupiah(decision === "refund_penuh" ? d.full_amount : Number(digits(amount)) || 0)}?`}>
        {decision.startsWith("refund") ? "Refund dicatat dan menunggu transfer manual dari rekening Frosmart." : decision === "kirim_ulang" ? "Dapur menyiapkan ulang produknya. Atur kirimannya di Pesanan & pengiriman, lalu tutup komplain ini." : "Pembeli dikabari bahwa laporannya tidak disetujui, beserta alasannya."}
      </ConfirmDialog>
    </div>
  );
}

const BLN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BLN[d.getUTCMonth()]} ${timeWIB(iso)}`; };

/** Minta kronologi ke dapur (muncul di portal penjual › Komplain) dan tampilkan jawabannya. */
function KitchenChronology({ no, kitchen, k, closed, onDone }: { no: string; kitchen: string; k: ComplaintDetail["kitchen_chronology"]; closed: boolean; onDone: () => void }) {
  const id = useId();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("Mohon ceritakan proses produksi, pembekuan, dan pengemasan untuk pesanan ini, sertakan foto bila ada.");
  const [hours, setHours] = useState(24);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setErr("");
    try {
      await api(`/complaints/${no}/kitchen-request`, { method: "POST", body: { note, due_hours: hours } });
      toast({ title: `Permintaan kronologi dikirim ke ${kitchen}` });
      setOpen(false);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && (e.fields.note || e.fields.due_hours)) setErr(e.fields.note ?? e.fields.due_hours ?? "");
      else setErr(e instanceof ApiError ? e.message : "Coba lagi.");
    } finally {
      setBusy(false);
    }
  };
  const lateReply = !k.response && k.due_at && new Date(k.due_at) < new Date();
  return (
    <div className="mt-4 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="label-mono text-muted">Kronologi dari dapur</p>
        {k.requested_at && !k.response ? <Chip tone={lateReply ? "warn" : "yellow"}>{lateReply ? "Lewat batas" : `Menunggu · batas ${k.due_at ? dmt(k.due_at) : "—"}`}</Chip>
          : k.response ? <Chip tone="success">Dijawab {k.responded_at ? dmt(k.responded_at) : ""}</Chip> : null}
      </div>
      {k.request ? <p className="mt-2 text-[14px] text-muted">Diminta {k.requested_at ? dmt(k.requested_at) : ""}: “{k.request}”</p> : null}
      {k.response ? (
        <>
          <blockquote className="mt-2 whitespace-pre-line rounded-xl bg-bg px-4 py-3 text-[15px]">{k.response}</blockquote>
          {k.photos.length ? (
            <div className="mt-2 grid grid-cols-3 gap-3">{k.photos.map((u, i) => (
              <a key={i} href={u} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- presigned */}
                <img src={u} alt={`Foto dari dapur ${i + 1}`} className="aspect-[4/3] w-full rounded-xl object-cover" />
              </a>))}</div>
          ) : null}
        </>
      ) : !k.requested_at ? <p className="mt-2 text-[14px] text-muted">Belum diminta. Dapur menjawab dari portal penjual tanpa melihat data pribadi pembeli.</p> : null}
      {!closed && !open ? (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => setOpen(true)}>{k.requested_at ? "Minta ulang kronologi" : "Minta kronologi ke dapur"}</Button>
      ) : null}
      {open ? (
        <div className="mt-3 space-y-2">
          <label htmlFor={`${id}-n`} className="block text-[14px] font-bold">Pesan untuk dapur</label>
          <textarea id={`${id}-n`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={cn(inputClass, "h-auto py-2")} aria-invalid={!!err || undefined} />
          <label htmlFor={`${id}-h`} className="block text-[14px] font-bold">Batas jawab</label>
          <select id={`${id}-h`} value={hours} onChange={(e) => setHours(Number(e.target.value))} className={cn(inputClass.replace("w-full ", ""), "h-11 w-auto pr-9")}>
            {[6, 12, 24, 48].map((h) => <option key={h} value={h}>{h} jam</option>)}
          </select>
          {err ? <p className="text-[13px] text-danger">{err}</p> : null}
          <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setOpen(false)}>Batal</Button><Button size="sm" loading={busy} onClick={() => void send()}>Kirim ke dapur</Button></div>
          <p className="text-[12px] text-muted">Dapur mendapat notifikasi di portal (dan WA bila diaktifkan).</p>
        </div>
      ) : null}
    </div>
  );
}

function Detail({ no, onChanged, onMoved }: { no: string; onChanged: () => void; onMoved: (status: ComplaintStatus) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: d, isLoading, error } = useQuery({ queryKey: ["complaint", no], queryFn: () => api<ComplaintDetail>(`/complaints/${no}`) });
  const [wa, setWa] = useState<WaDraft | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setWa(null), [no]);
  if (isLoading) return <div className="rounded-[18px] border border-line bg-white p-5"><SkeletonList rows={4} /></div>;
  if (error || !d) return <Empty className="rounded-[18px] border border-line bg-white" title="Komplain tidak ditemukan" description={error instanceof ApiError ? error.message : ""} />;
  const c = d.complaint;
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["complaint", no] }); onChanged(); };
  const affected = d.items.filter((i) => i.affected);
  const tempRows = d.shipment.temps;
  const late = d.shipment.actual_minutes != null && d.shipment.actual_minutes > d.shipment.duration_minutes + 60;
  const closed = c.status === "selesai" || c.status === "ditolak";
  const waBtn = (draft: WaDraft, label: string) => (
    <WaButton phone={draft.phone} text={draft.text} editable recipientName={d.buyer.name} onOpened={(t) => { logWa({ ...draft, text: t }); toast({ title: "WA dibuka" }); }}>{label}</WaButton>
  );
  const setOpen = async (open: boolean) => {
    setBusy(true);
    try {
      await api(`/complaints/${no}/${open ? "reopen" : "close"}`, { method: "POST" });
      toast({ title: open ? "Komplain dibuka kembali" : "Komplain ditutup" });
      refresh();
      onMoved(open ? "diproses" : "selesai");
    } catch (e) {
      toast({ tone: "error", title: "Gagal", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally { setBusy(false); }
  };
  const statusChip: Record<string, [string, "yellow" | "purple" | "success" | "neutral"]> = { baru: ["Baru", "yellow"], diproses: ["Diproses", "purple"], selesai: ["Selesai", "success"], ditolak: ["Ditolak", "neutral"] };
  const handled = c.decided_at ? Math.round((new Date(c.closed_at ?? c.decided_at).getTime() - new Date(c.created_at).getTime()) / 60000) : null;

  return (
    <section aria-label={`Komplain ${c.no}`} className="@container min-w-0 rounded-[18px] border border-line bg-white">
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-line px-5 py-4">
        <h2 className="text-[18px] font-bold">{c.no}</h2>
        <Chip tone={statusChip[c.status]![1]}>{statusChip[c.status]![0]}</Chip>
        <p className="text-[14px] text-muted">{d.buyer.name} · <Link href={`/pesanan/${d.order.order_no}`} className="font-bold text-purple underline underline-offset-2">{d.order.order_no}</Link> · masuk {dm(c.created_at)} {timeWIB(c.created_at)}</p>
        <a href={`https://wa.me/${d.buyer.phone}`} target="_blank" rel="noopener noreferrer" className="ml-auto text-[15px] font-bold text-purple">Chat pembeli</a>
      </header>
      <div className="space-y-5 px-5 py-5">
        {closed ? (
          <div className={cn("flex items-center gap-4 rounded-2xl px-5 py-4", c.status === "selesai" ? "bg-success-soft text-success" : "bg-bg text-ink")}>
            <span className={cn("grid size-10 place-items-center rounded-full text-white", c.status === "selesai" ? "bg-success" : "bg-muted")}><Check size={20} aria-hidden /></span>
            <div>
              <p className="text-[17px] font-bold">{c.status === "selesai" ? `Komplain selesai${c.refund_amount ? ` · refund ${rupiah(c.refund_amount)} ditransfer` : ""}` : "Laporan tidak disetujui"}</p>
              <p className="text-[14px]">{c.closed_at ? `Ditutup ${dm(c.closed_at)} ${timeWIB(c.closed_at)}` : ""}{c.reply_message ? " · pesan WA disiapkan untuk pembeli" : ""}</p>
            </div>
          </div>
        ) : null}
        {closed ? (
          <dl>
            <Row k="Keputusan">{DECISIONS.find((x) => x[0] === c.decision)?.[1] ?? "—"}</Row>
            {c.liable_party ? <Row k="Penanggung">{d.liable_parties[c.liable_party]}</Row> : null}
            <Row k="Ditangani">{c.decided_by ?? "—"}{handled != null ? ` · ${minutesText(handled)} sejak laporan` : ""}</Row>
            <Row k="Penyebab">{c.cause ?? "—"}</Row>
            <Row k="Pesan ke pembeli">{c.reply_message || "—"}</Row>
          </dl>
        ) : (
          <div className={cn("grid grid-cols-1 gap-5", c.status === "baru" && "@3xl:grid-cols-2")}>
            <div>
              <p className="label-mono text-muted">Laporan pembeli</p>
              <dl className="mt-2">
                <Row k="Masalah"><b>{c.category}</b></Row>
                <Row k="Produk">{affected.map((i) => `${i.name} · ${i.qty} pak · ${rupiah(i.unit_price * i.qty)}`).join("; ") || "—"}</Row>
                <Row k="Dapur">{d.shipment.kitchen_name}</Row>
                <Row k="Suhu dilaporkan">{c.temp_reported != null ? <><b className="num">{String(c.temp_reported).replace("-", "−").replace(".", ",")} °C</b> (foto termometer)</> : "—"}</Row>
              </dl>
              <blockquote className="mt-3 rounded-xl bg-bg px-4 py-3 text-[15px]">“{c.message}”</blockquote>
              <div className="mt-3 grid grid-cols-3 gap-3">
                {c.photos.map((u, i) => (
                  <a key={i} href={u} target="_blank" rel="noopener noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element -- presigned */}
                    <img src={u} alt={`Foto pembeli ${i + 1}`} className="aspect-[4/3] w-full rounded-xl object-cover" />
                    <span className="mt-1 block text-[12px] text-muted">Foto pembeli {i + 1}</span>
                  </a>
                ))}
              </div>
              {d.kitchen_chronology ? <KitchenChronology no={c.no} kitchen={d.shipment.kitchen_name} k={d.kitchen_chronology} closed={closed} onDone={refresh} /> : null}
            </div>
            {c.status === "baru" ? (
              <div>
                <p className="label-mono text-muted">Data dari pengiriman</p>
                <figure className="mt-2 -rotate-1 rounded-sm bg-paper px-4 py-3 font-mono text-[13px] shadow-slip">
                  <div className="flex justify-between text-[11px] font-semibold"><span>LOG SUHU K{d.order.seq}</span><span className="text-muted">ORD-…{d.order.order_no.slice(-4)}</span></div>
                  <table className="mt-1 w-full"><tbody>
                    {tempRows.length ? tempRows.map((t) => (
                      <tr key={t.stage} className={cn("border-t border-dashed border-[#d8d4c8]", !t.safe && "text-danger")}>
                        <td className="py-1.5 pr-2">{timeWIB(t.at)}</td><td className="capitalize">{t.stage === "jemput" ? "Jemput" : t.stage === "perjalanan" ? "Perjalanan" : "Tiba"}</td><td className="text-right">{t.text}</td>
                      </tr>
                    )) : <tr><td className="py-2 text-muted">Belum ada catatan suhu</td></tr>}
                  </tbody></table>
                </figure>
                <dl className="mt-3">
                  <Row k="Kurir">{d.shipment.courier_name ?? "—"}{d.shipment.courier_name ? ` · ${d.shipment.courier_phone_masked}` : ""}</Row>
                  <Row k="Durasi antar">{d.shipment.actual_minutes != null ? <><b className={cn(late && "text-danger")}>{minutesText(d.shipment.actual_minutes)}</b> (normal ±{Math.round(d.shipment.duration_minutes / 60)} jam)</> : "—"}</Row>
                  <Row k="Ice gel">{d.shipment.ice_gel_packs} pak (standar {d.shipment.ice_gel_standard}{d.shipment.ice_gel_standard === 3 ? " untuk > 2 jam" : ""})</Row>
                </dl>
                {d.shipment.hot_in_transit ? (
                  <p className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-[14px] text-warn"><span className="label-mono mr-2">Perhatian</span>Suhu sudah di atas −15 °C sebelum tiba.{late ? " Kemungkinan besar keterlambatan kurir." : ""}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {c.status === "baru" ? <div className="border-t border-line pt-5"><Decision d={d} onDone={(w) => { setWa(w); refresh(); onMoved(w.template_key === "komplain_tolak" ? "ditolak" : "diproses"); }} /></div> : null}

        {c.status === "diproses" && d.refund && d.refund.status === "menunggu" ? (
          <div className="space-y-4 border-t border-line pt-5">
            <p className="flex flex-wrap items-center gap-2 text-[14px]"><Chip tone="purple">Refund disetujui · {c.decided_by} {c.decided_at ? `${dm(c.decided_at)} ${timeWIB(c.decided_at)}` : ""}</Chip>
              <span className="text-muted">Ditanggung: {d.liable_parties[d.refund.liable_party]?.toLowerCase()}</span></p>
            <RefundForm refundId={d.refund.id} amount={d.refund.amount} buyerName={d.buyer.name} banks={d.banks}
              toAccount={{ bank: d.buyer.refund_bank, account_no: d.buyer.refund_account_no, account_name: d.buyer.refund_account_name }}
              onDone={(w) => { setWa(w); refresh(); onMoved("selesai"); }} />
            <p className="rounded-xl bg-ice px-4 py-3 text-[14px] text-ice-ink"><span className="label-mono mr-2">Info</span>
              {d.refund.liable_party === "mitra_logistik" ? `Klaim ke mitra logistik dicatat terpisah di catatan internal. Pencairan ${d.shipment.kitchen_name} tidak dipotong.` :
                d.refund.liable_party === "dapur" ? `Refund ini mengurangi pencairan ${d.shipment.kitchen_name} periode ini.` : "Refund ditanggung Frosmart, pencairan dapur tidak dipotong."}</p>
          </div>
        ) : null}

        {c.status === "diproses" && (!d.refund || d.refund.status === "ditransfer") ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
            <p className="flex-1 text-[15px]">{c.decision === "kirim_ulang" ? "Kirim ulang disetujui. Setelah kiriman pengganti diterima, tutup komplain ini." : "Refund sudah ditransfer."}</p>
            <Button loading={busy} onClick={() => setOpen(false)}>Tutup komplain</Button>
          </div>
        ) : null}

        {wa || (closed && c.reply_message) ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-success-soft/60 px-4 py-3">
            <p className="flex-1 text-[14px]">Kabari {d.buyer.name} lewat WhatsApp. Teks bisa diubah sebelum dikirim.</p>
            {waBtn(wa ?? { template_key: "komplain", phone: d.buyer.phone, text: c.reply_message, entity: "complaint", entity_id: c.no }, "Kirim pesan WA")}
          </div>
        ) : null}

        {closed ? (
          <div className="flex gap-3">
            <Button variant="outline" className="border-line" loading={busy} onClick={() => setOpen(true)}>Buka kembali</Button>
            <Link href={`/pesanan/${d.order.order_no}`} className="inline-flex h-11 items-center rounded-[11px] border border-line px-4 font-bold hover:bg-bg">Lihat pesanan</Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function CancelRefundPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const toast = useToast();
  const { data: d, isLoading } = useQuery({ queryKey: ["refund", id], queryFn: () => api<RefundDetail>(`/refunds/${id}`) });
  const [wa, setWa] = useState<WaDraft | null>(null);
  if (isLoading || !d) return <div className="rounded-[18px] border border-line bg-white p-5"><SkeletonList rows={3} /></div>;
  return (
    <section className="rounded-[18px] border border-line bg-white">
      <header className="border-b border-line px-5 py-4">
        <h2 className="text-[18px] font-bold">Refund pembatalan · <Link href={`/pesanan/${d.order_no}`} className="text-purple underline underline-offset-2">{d.order_no}</Link></h2>
        <p className="text-[14px] text-muted">{d.buyer_name} · dicatat {dm(d.created_at)} {timeWIB(d.created_at)}</p>
      </header>
      <div className="px-5 py-5">
        {d.status === "ditransfer" || wa ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-success-soft px-4 py-3 text-success">
            <p className="flex-1 font-bold">Refund sudah ditransfer.</p>
            {wa ? <WaButton phone={wa.phone} text={wa.text} editable recipientName={d.buyer_name} onOpened={(t) => { logWa({ ...wa, text: t }); toast({ title: "WA dibuka" }); }}>Kirim kabar via WA</WaButton> : null}
          </div>
        ) : (
          <RefundForm refundId={d.id} amount={d.amount} buyerName={d.buyer_name} banks={d.banks} toAccount={d.to_account} onDone={(w) => { setWa(w); onChanged(); }} />
        )}
      </div>
    </section>
  );
}

/** Admin-Komplain--tinjau / --refund / --selesai. */
export function Complaints() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const qc = useQueryClient();
  const sid = useId();
  const status = (TABS.some((t) => t[0] === sp.get("status")) ? sp.get("status") : "baru") as ComplaintStatus;
  const q = sp.get("q") ?? "";
  const cause = sp.get("penyebab") ?? "";
  const pick = sp.get("pilih") ?? "";
  const set = (patch: Record<string, string>) => {
    const n = new URLSearchParams({ status, q, penyebab: cause, pilih: pick, ...patch });
    for (const [k, v] of [...n]) if (!v || (k === "status" && v === "baru")) n.delete(k);
    router.replace(`${path}${n.size ? `?${n}` : ""}`, { scroll: false });
  };
  const [qq, setQq] = useState(q);
  useEffect(() => { const t = setTimeout(() => { if (qq !== q) set({ q: qq, pilih: "" }); }, 350); return () => clearTimeout(t); }); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, isLoading } = useQuery({
    queryKey: ["complaints", status, q, cause], queryFn: () => api<ComplaintList>(`/complaints?${new URLSearchParams({ status, q, cause })}`),
    placeholderData: keepPreviousData, refetchInterval: 30_000,
  });
  const items = data?.items ?? [];
  const current = pick || items[0]?.complaint_no || (data?.cancel_refunds[0] ? `refund:${data.cancel_refunds[0].id}` : "");
  const changed = () => { void qc.invalidateQueries({ queryKey: ["complaints"] }); void qc.invalidateQueries({ queryKey: ["badges"] }); };
  return (
    <>
      <MobileTop back="/" title="Komplain & refund" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <h1 className="font-heading hidden text-[36px] leading-none lg:block">Komplain &amp; refund</h1>
        <p className="mt-2 hidden text-[15px] text-muted lg:block">Laporan masalah dari pembeli setelah paket diterima.</p>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {TABS.map(([k, l]) => {
            const n = k === "baru" ? data?.counts.baru : k === "diproses" ? data?.counts.diproses : undefined;
            return <button key={k} type="button" onClick={() => set({ status: k, pilih: "" })} aria-current={status === k ? "page" : undefined}
              className={cn("h-10 rounded-full border px-4 text-[15px] font-bold", status === k ? "border-ink bg-ink text-white" : "border-line bg-white")}>{l}{n ? ` · ${n}` : ""}</button>;
          })}
          <div className="relative min-w-[220px] flex-1 sm:max-w-[300px]">
            <label htmlFor={sid} className="sr-only">Cari komplain</label>
            <Search size={18} aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input id={sid} type="search" value={qq} onChange={(e) => setQq(e.target.value)} placeholder="Cari no. komplain, pesanan, pembeli" className={cn(inputClass, "h-11 pl-10")} />
          </div>
          <label htmlFor={`${sid}-c`} className="sr-only">Penyebab</label>
          <select id={`${sid}-c`} value={cause} onChange={(e) => set({ penyebab: e.target.value, pilih: "" })} className={cn(inputClass.replace("w-full ", ""), "h-11 w-auto pr-9")}>
            <option value="">Semua penyebab</option>
            {data?.causes.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[300px_1fr]">
          <div className="space-y-2.5">
            {isLoading ? <SkeletonList rows={3} /> : items.length === 0 ? (
              <Empty className="rounded-2xl border border-line bg-white py-8" title={q ? `Tidak ada komplain “${q}”` : status === "baru" ? "Tidak ada komplain baru" : "Belum ada data"}
                description={status === "baru" && !q ? "Laporan pembeli muncul di sini otomatis." : undefined} />
            ) : items.map((r) => {
              const [due, cls] = dueText(r);
              return (
                <button key={r.id} type="button" onClick={() => set({ pilih: r.complaint_no })} aria-current={current === r.complaint_no ? "true" : undefined}
                  className={cn("block w-full rounded-2xl border bg-white px-4 py-3 text-left", current === r.complaint_no ? "border-2 border-purple px-[15px] py-[11px]" : "border-line")}>
                  <div className="flex justify-between"><span className="num text-[14px] font-semibold">{shortNo(r.complaint_no)}</span><span className={cn("text-[13px] font-bold", cls)}>{due}</span></div>
                  <p className="font-bold">{r.category}</p>
                  <p className="text-[14px] text-muted">{shortName(r.buyer_name)} · {r.order_no} · {r.products}</p>
                </button>
              );
            })}
            {data?.cancel_refunds.length ? (
              <div className="pt-2">
                <p className="label-mono mb-2 text-muted">Refund pembatalan</p>
                {data.cancel_refunds.map((rf) => (
                  <button key={rf.id} type="button" onClick={() => set({ pilih: `refund:${rf.id}` })}
                    className={cn("mb-2.5 block w-full rounded-2xl border bg-white px-4 py-3 text-left", current === `refund:${rf.id}` ? "border-2 border-purple" : "border-line")}>
                    <div className="flex justify-between"><span className="num text-[14px] font-semibold">{rf.order_no}</span><span className="text-[13px] font-bold text-purple">menunggu transfer</span></div>
                    <p className="font-bold">{rupiah(rf.amount)} · {shortName(rf.buyer_name)}</p>
                    <p className="text-[14px] text-muted">{rf.cancelled_reason}</p>
                  </button>
                ))}
              </div>
            ) : null}
            <p className="rounded-2xl bg-ice px-4 py-3 text-[14px] leading-relaxed text-ice-ink"><span className="label-mono mr-2">Info</span>Target tanggapan 1×24 jam sejak laporan masuk. Pembeli bisa melapor sampai 2×24 jam setelah paket diterima.</p>
          </div>
          {current.startsWith("refund:") ? <CancelRefundPanel key={current} id={current.slice(7)} onChanged={changed} /> : current ? <Detail key={current} no={current} onChanged={changed} onMoved={(st) => set({ status: st, pilih: current })} /> : null}
        </div>
      </div>
    </>
  );
}
