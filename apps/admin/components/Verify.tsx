"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Search } from "lucide-react";
import {
  BottomSheet, Button, ConfirmDialog, Empty, PlaceholderChip, SkeletonList, WaButton, cn, inputClass, rupiah, useToast,
} from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { dateSlash, minutesText, timeWIB } from "@/lib/format";
import type { ProofDetail, ProofItem, ProofList, WaDraft } from "@/lib/types";
import { MobileTop } from "./Shell";
import { logWa } from "./wa";

type Status = "menunggu" | "diterima" | "ditolak";

const BankName = ({ v }: { v?: string | null }) => (!v ? <>—</> : v.startsWith("[") ? <PlaceholderChip>{v.replace("NAMA ", "")}</PlaceholderChip> : <>{v}</>);

function diffText(diff: number) {
  if (diff === 0) return { text: "Nominal cocok", ok: true };
  return { text: `Selisih ${diff < 0 ? "−" : "+"}${rupiah(Math.abs(diff)).replace("Rp", "Rp")}`, ok: false };
}

function useFilters() {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const status = (["diterima", "ditolak"].includes(sp.get("status") ?? "") ? sp.get("status") : "menunggu") as Status;
  const f = { status, q: sp.get("q") ?? "", bank: sp.get("bank") ?? "", sort: sp.get("sort") ?? "oldest" };
  const set = (patch: Partial<typeof f>) => {
    const n = new URLSearchParams({ ...f, ...patch } as Record<string, string>);
    for (const [k, v] of [...n]) if (!v || (k === "status" && v === "menunggu") || (k === "sort" && v === "oldest")) n.delete(k);
    router.replace(`${path}${n.size ? `?${n}` : ""}`, { scroll: false });
  };
  const qs = (() => {
    const n = new URLSearchParams();
    if (f.status !== "menunggu") n.set("status", f.status);
    if (f.q) n.set("q", f.q);
    if (f.bank) n.set("bank", f.bank);
    if (f.sort !== "oldest") n.set("sort", f.sort);
    return n.size ? `?${n}` : "";
  })();
  return { f, set, qs };
}

function useProofs(f: ReturnType<typeof useFilters>["f"]) {
  const p = new URLSearchParams({ status: f.status, q: f.q, bank: f.bank, sort: f.sort });
  return useQuery({
    queryKey: ["proofs", f.status, f.q, f.bank, f.sort],
    queryFn: () => api<ProofList>(`/payment-proofs?${p}`),
    placeholderData: keepPreviousData,
    refetchInterval: 20_000,
  });
}

function StatusTabs({ value, waiting, onChange, pills }: { value: Status; waiting: number; onChange: (s: Status) => void; pills?: boolean }) {
  const tabs: [Status, string][] = [["menunggu", `Menunggu · ${waiting}`], ["diterima", "Diterima"], ["ditolak", "Ditolak"]];
  return (
    <div role="tablist" aria-label="Status bukti" className={cn("flex gap-1", pills ? "gap-2" : "rounded-[14px] border border-line bg-white p-1")}>
      {tabs.map(([k, l]) => (
        <button key={k} role="tab" type="button" aria-selected={value === k} onClick={() => onChange(k)}
          className={cn("h-9 rounded-[10px] px-3.5 text-[15px] font-semibold", pills && "h-[34px] rounded-full border px-3.5 text-[14px]",
            value === k ? "border-ink bg-ink text-white" : cn("text-ink/80 hover:bg-bg", pills && "border-line bg-white"))}>
          {l}
        </button>
      ))}
    </div>
  );
}

function ProofCard({ p, active, href, status }: { p: ProofItem; active: boolean; href: string; status: Status }) {
  const d = diffText(p.diff);
  return (
    <Link href={href} scroll={false} aria-current={active ? "true" : undefined}
      className={cn("block rounded-2xl border bg-white px-4 py-3 hover:border-purple/60", active ? "border-2 border-purple px-[15px] py-[11px]" : "border-line")}>
      <div className="flex items-center justify-between">
        <span className="num text-[14px] font-semibold">{p.order_no}</span>
        <span className={cn("num text-[13px] font-semibold", status === "menunggu" && p.stale ? "text-warn" : "text-muted")}>
          {status === "menunggu" ? minutesText(p.wait_minutes) : p.reviewed_at ? timeWIB(p.reviewed_at) : ""}
        </span>
      </div>
      <p className="font-bold">{p.buyer_name}</p>
      <div className="flex items-center justify-between gap-2 text-[14px]">
        <span className="text-muted"><span className="hidden lg:inline">Tagihan </span>{rupiah(p.total)}<span className="lg:hidden"> · {d.ok ? "nominal cocok" : d.text.toLowerCase()}</span></span>
        <span className={cn("hidden font-bold lg:inline", d.ok ? "text-success" : "text-warn")}>{d.text}</span>
      </div>
    </Link>
  );
}

function ProofImage({ d, dark }: { d: ProofDetail; dark?: boolean }) {
  const pr = d.proof;
  return (
    <div className={cn("grid aspect-[4/5] place-items-center overflow-hidden rounded-2xl p-3 sm:aspect-[5/6]", dark ? "aspect-[16/9] bg-ink" : "border border-line bg-bg")}>
      {pr.is_pdf || !pr.url ? (
        <span className={cn("flex flex-col items-center gap-2 text-sm", dark ? "text-white/80" : "text-muted")}><FileText size={36} aria-hidden />Bukti PDF</span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- URL bertanda tangan berumur pendek
        <img src={pr.url} alt={`Bukti transfer ${d.order.order_no}`} className="max-h-full max-w-full rounded-lg object-contain shadow-[0_10px_24px_-14px_rgb(0_0_0/0.45)]" />
      )}
    </div>
  );
}

function Match({ ok, children }: { ok: boolean | null; children?: React.ReactNode }) {
  if (ok === null) return <span />;
  return <span className={cn("text-[14px] font-bold", ok ? "text-success" : "text-warn")}>{children ?? (ok ? "Cocok" : "Beda")}</span>;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function suggestNote(reason: string, d: ProofDetail) {
  const diff = d.order.total - d.proof.amount;
  if (reason === "Nominal kurang dari tagihan" && diff > 0)
    return `Nominal di bukti ${rupiah(d.proof.amount)}, kurang ${rupiah(diff)}${diff === d.order.unique_code ? " (kode unik)" : ""}. Transfer kekurangannya, lalu unggah kedua bukti.`;
  if (reason === "Dana belum masuk di mutasi") return "Dana belum terlihat di mutasi rekening Frosmart. Pastikan transfer berhasil, lalu unggah bukti yang terbaru.";
  if (reason === "Bukti buram atau terpotong") return "Bukti kurang jelas. Unggah tangkapan layar yang memperlihatkan nominal, tanggal, dan rekening tujuan.";
  return "";
}

function RejectForm({ d, onDone, onCancel }: { d: ProofDetail; onDone: (wa: WaDraft) => void; onCancel: () => void }) {
  const id = useId();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    if (!reason) { setErr({ reason: "Pilih alasan supaya pembeli tahu apa yang harus diperbaiki." }); return; }
    setLoading(true);
    try {
      const r = await api<{ wa: WaDraft }>(`/payment-proofs/${d.proof.id}/reject`, { method: "POST", body: { reason, note } });
      toast({ title: "Bukti ditolak", description: `${d.order.order_no}: pembeli bisa unggah ulang sampai ${d.order.deadline_text}.` });
      onDone(r.wa);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErr(e.fields);
      else toast({ tone: "error", title: "Penolakan belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi.", action: { label: "Coba lagi", onClick: () => void submit() } });
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={`${id}-r`} className="mb-1.5 block text-[15px] font-bold">Alasan</label>
        <select id={`${id}-r`} value={reason} aria-invalid={!!err.reason} aria-describedby={err.reason ? `${id}-re` : undefined}
          onChange={(e) => { setReason(e.target.value); setErr({}); if (!note || note === suggestNote(reason, d)) setNote(suggestNote(e.target.value, d)); }}
          className={cn(inputClass, "h-12")}>
          <option value="">Pilih alasan…</option>
          {d.reject_reasons.map((r) => <option key={r}>{r}</option>)}
        </select>
        {err.reason ? <p id={`${id}-re`} className="mt-1.5 text-sm text-danger">{err.reason}</p> : null}
      </div>
      <div>
        <label htmlFor={`${id}-n`} className="mb-1.5 block text-[15px] font-bold">Catatan untuk pembeli</label>
        <textarea id={`${id}-n`} rows={3} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} aria-invalid={!!err.note}
          className={cn(inputClass, "h-auto py-2.5")} />
        {err.note ? <p className="mt-1.5 text-sm text-danger">{err.note}</p> : null}
      </div>
      <div className="flex gap-2.5">
        <Button className="bg-warn text-white hover:bg-[#7f3906]" loading={loading} onClick={submit}>Kirim penolakan</Button>
        <Button variant="outline" onClick={onCancel} disabled={loading}>Batal</Button>
      </div>
      <p className="text-[13px] text-muted">Pembeli bisa unggah ulang sampai batas bayar. Stok tetap ditahan.</p>
    </div>
  );
}

function Detail({ no, mobile }: { no: string; mobile?: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: d, error, isLoading } = useQuery({
    queryKey: ["proof", no], queryFn: () => api<ProofDetail>(`/verifications/${no}`), refetchInterval: 30_000,
  });
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [keepEditing, setKeepEditing] = useState(false);
  const [lastWa, setLastWa] = useState<WaDraft | null>(null);
  useEffect(() => { setChecked(false); setRejecting(false); setLastWa(null); setKeepEditing(false); }, [no]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["proof", no] });
    void qc.invalidateQueries({ queryKey: ["proofs"] });
    void qc.invalidateQueries({ queryKey: ["badges"] });
  };

  if (isLoading) return <div className="p-5"><SkeletonList rows={3} slowHint="Memuat bukti… lebih dari 10 detik? Cek koneksi." /></div>;
  if (error || !d) {
    return <Empty className="py-16" title="Bukti tidak ditemukan" description={error instanceof ApiError ? error.message : "Muat ulang halaman."} />;
  }
  const pr = d.proof;
  const o = d.order;
  const pending = pr.status === "menunggu" && o.payment_status === "menunggu_verifikasi";
  const diff = pr.amount - o.total;
  const destOk = pr.dest_bank ? d.banks.some((b) => b.bank === pr.dest_bank) : null;

  const accept = async () => {
    setAccepting(true);
    try {
      const r = await api<{ order_no: string; kitchen_count: number; buyer_name: string; wa: WaDraft; undo_until: string }>(`/payment-proofs/${pr.id}/accept`, { method: "POST", body: { mutation_checked: true } });
      setConfirm(false);
      setLastWa(r.wa);
      refresh();
      toast({
        title: "Pembayaran diterima", description: `${r.order_no} diteruskan ke ${r.kitchen_count} dapur. Kabari ${r.buyer_name} lewat tombol WA.`,
        undoSeconds: 8,
        onUndo: async () => {
          try {
            await api(`/payment-proofs/${pr.id}/undo`, { method: "POST" });
            setLastWa(null);
            refresh();
            toast({ title: "Penerimaan dibatalkan", description: "Bukti kembali ke antrean." });
          } catch (e) {
            toast({ tone: "error", title: "Tidak bisa dibatalkan", description: e instanceof ApiError ? e.message : "Coba lagi." });
          }
        },
      });
    } catch (e) {
      setConfirm(false);
      toast({ tone: "error", title: "Pembayaran belum diterima", description: e instanceof ApiError ? e.message : "Koneksi terputus. Coba lagi.", action: { label: "Coba lagi", onClick: () => void accept() } });
      refresh();
    } finally {
      setAccepting(false);
    }
  };

  const viewer = d.viewers[0];
  const rows: [string, React.ReactNode, React.ReactNode, React.ReactNode][] = [
    ["Nominal", <b key="t">{rupiah(o.total)}</b>, <b key="b">{rupiah(pr.amount)}</b>, <Match key="m" ok={diff === 0}>{diff === 0 ? "Cocok" : `Selisih ${diff < 0 ? "−" : "+"}${rupiah(Math.abs(diff))}`}</Match>],
    ["Rekening tujuan", <BankName key="t" v={pr.dest_bank ?? (d.banks.length === 1 ? d.banks[0]!.bank : null)} />, <BankName key="b" v={pr.dest_bank} />, <Match key="m" ok={destOk} />],
    ["Bank pengirim", "—", pr.sender_bank, <span key="m" />],
    ["Nama pengirim", o.buyer_name, pr.sender_name, <Match key="m" ok={sameName(o.buyer_name, pr.sender_name)}>{sameName(o.buyer_name, pr.sender_name) ? "Cocok" : "Beda nama"}</Match>],
    ["Batas bayar", `${o.deadline_text} · ${o.remaining_text}`, "", <span key="m" />],
  ];

  const waDraft = lastWa ?? (pr.status === "diterima" ? d.wa.diterima : pr.status === "ditolak" ? d.wa.ditolak : null);
  const waBlock = waDraft ? (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-success-soft/60 px-4 py-3">
      <p className="flex-1 text-[14px]">
        {pr.status === "diterima" ? <><b>Pembayaran diterima</b>{pr.reviewed_by ? ` oleh ${pr.reviewed_by}` : ""}{pr.reviewed_at ? ` · ${timeWIB(pr.reviewed_at)}` : ""}.</>
          : <><b>Bukti ditolak:</b> {pr.reject_reason}{pr.reject_note ? `. ${pr.reject_note}` : ""}</>}
      </p>
      <WaButton phone={waDraft.phone} text={waDraft.text} editable recipientName={o.buyer_name}
        onOpened={(t) => { logWa({ ...waDraft, text: t }); toast({ title: "WA dibuka", description: `Pesan untuk ${o.buyer_name} siap dikirim dari WhatsApp.` }); }}>
        Kabari pembeli
      </WaButton>
    </div>
  ) : null;

  const conflict = viewer && pending && !keepEditing ? (
    <div className="rounded-xl bg-warn-soft px-4 py-3 text-[14px] text-warn" role="alert">
      <span className="label-mono mr-2">Perhatian</span>
      <b>Pesanan ini sedang dibuka {viewer.name}</b> (sejak {timeWIB(viewer.since)}). Keputusanmu bisa bentrok dengan {viewer.name}.
      <span className="mt-2 flex gap-2">
        <Button size="sm" variant="outline" onClick={refresh}>Muat ulang</Button>
        <Button size="sm" variant="outline" onClick={() => setKeepEditing(true)}>Tetap buka</Button>
      </span>
    </div>
  ) : null;

  const confirmDialog = (
    <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={accept} loading={accepting}
      title={`Terima pembayaran ${rupiah(o.total)}?`} confirmLabel="Ya, terima" requireCheck="Saya sudah cek mutasi rekening">
      Pastikan dana sudah masuk di mutasi {pr.dest_bank ? <BankName v={pr.dest_bank} /> : "rekening Frosmart"}. Setelah diterima, pesanan diteruskan ke dapur dan pembeli dapat notifikasi.
    </ConfirmDialog>
  );

  if (mobile) {
    return (
      <>
        <MobileTop back="/verifikasi" title={o.order_no} right={<span className={cn("num px-2 text-[14px] font-semibold", pending ? "text-yellow" : "text-white/70")}>{pending ? minutesText(pr.wait_minutes) : ""}</span>} />
        <div className="space-y-3 px-4 py-4 pb-28">
          {conflict}
          <ProofImage d={d} dark />
          {pr.url ? <a href={pr.url} target="_blank" rel="noopener noreferrer" className="block text-center text-[15px] font-bold text-purple">Perbesar bukti</a> : null}
          <section className="rounded-2xl border border-line bg-white px-4 py-3">
            <h2 className="pb-1 font-bold">Cocokkan</h2>
            <dl className="divide-y divide-line text-[15px]">
              <div className="grid grid-cols-[110px_1fr] py-2"><dt className="text-muted">Tagihan</dt><dd className="font-bold">{rupiah(o.total)}</dd></div>
              <div className="grid grid-cols-[110px_1fr] py-2"><dt className="text-muted">Di bukti</dt><dd>{rupiah(pr.amount)} · <Match ok={diff === 0}>{diff === 0 ? "cocok" : `selisih ${diff < 0 ? "−" : "+"}${rupiah(Math.abs(diff))}`}</Match></dd></div>
              <div className="grid grid-cols-[110px_1fr] py-2"><dt className="text-muted">Rek. tujuan</dt><dd><BankName v={pr.dest_bank} /></dd></div>
              <div className="grid grid-cols-[110px_1fr] py-2"><dt className="text-muted">Pengirim</dt><dd>{pr.sender_bank} a.n. {pr.sender_name}</dd></div>
            </dl>
          </section>
          {pending ? (
            <label className="flex cursor-pointer gap-3 rounded-2xl border-2 border-purple bg-white p-4 text-[15px]">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-purple" />
              Dana {rupiah(o.total)} sudah masuk di mutasi rekening (cek di m-banking)
            </label>
          ) : waBlock}
          <p className="flex gap-3 rounded-xl bg-ice px-4 py-2.5 text-[14px] text-ice-ink"><span className="label-mono pt-0.5">Info</span>Tagihan {o.ship_count} kiriman · {o.buyer_name} · checkout {timeWIB(o.created_at)}</p>
        </div>
        {pending ? (
          <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-[1fr_1.85fr] gap-3 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <Button variant="outline" className="h-12 rounded-xl border-danger/50 text-danger" onClick={() => setRejecting(true)}>Tolak</Button>
            <Button className="h-12 rounded-xl" disabled={!checked} onClick={() => setConfirm(true)}>Terima pembayaran</Button>
          </div>
        ) : null}
        <BottomSheet open={rejecting} onClose={() => setRejecting(false)} title="Tolak bukti transfer?">
          <RejectForm d={d} onCancel={() => setRejecting(false)} onDone={(wa) => { setRejecting(false); setLastWa(wa); refresh(); }} />
        </BottomSheet>
        {confirmDialog}
      </>
    );
  }

  return (
    <section aria-label={`Bukti ${o.order_no}`} className="@container min-w-0 rounded-[18px] border border-line bg-white">
      <header className="flex flex-wrap items-baseline gap-x-2 border-b border-line px-5 py-4">
        <h2 className="num text-[18px] font-semibold">{o.order_no}</h2>
        <p className="order-last basis-full text-[15px] text-muted @2xl:order-none @2xl:basis-0 @2xl:flex-1"><span className="hidden @2xl:inline">· </span>{o.buyer_name} · {o.ship_count} kiriman · bukti diunggah {timeWIB(pr.created_at)}</p>
        <Link href={`/pesanan/${o.order_no}`} className="ml-auto text-[15px] font-bold text-purple hover:underline">Detail pesanan</Link>
      </header>
      <div className="grid grid-cols-1 gap-5 p-5 @2xl:grid-cols-[250px_1fr]">
        <div>
          <ProofImage d={d} />
          {pr.url ? <a href={pr.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-[15px] font-bold text-purple hover:underline">Buka gambar asli</a> : null}
          <p className="mt-1 text-[13px] text-muted">Diunggah {dateSlash(pr.created_at)} WIB</p>
        </div>
        <div className="min-w-0 space-y-4">
          {conflict}
          <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-[15px]">
            <thead className="text-[13px] text-muted"><tr className="border-b border-line"><th className="pb-2 font-semibold">Data</th><th className="pb-2 font-semibold">Tagihan</th><th className="pb-2 font-semibold">Dari pembeli</th><th className="pb-2"><span className="sr-only">Hasil</span></th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map(([k, a, b, m]) => (
                <tr key={k}><td className="py-2.5 text-muted">{k}</td><td className="py-2.5">{a}</td><td className="py-2.5">{b}</td><td className="py-2.5 text-right">{m}</td></tr>
              ))}
            </tbody>
          </table>
          </div>
          {pending ? (
            <>
              <label className="flex cursor-pointer gap-3 rounded-xl bg-yellow-soft px-4 py-3 text-[15px]">
                <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-0.5 size-[18px] shrink-0 accent-purple" />
                <span><b>Dana sudah masuk di mutasi rekening.</b> Cek langsung di internet/mobile banking, jangan hanya dari bukti gambar.</span>
              </label>
              {rejecting ? (
                <div className="rounded-2xl border border-[#f3c9a8] bg-[#fffaf5] p-4">
                  <h3 className="mb-2 font-bold">Tolak bukti transfer</h3>
                  <RejectForm d={d} onCancel={() => setRejecting(false)} onDone={(wa) => { setRejecting(false); setLastWa(wa); refresh(); }} />
                </div>
              ) : (
                <div className="flex gap-3">
                  <Button size="lg" className="h-[50px] rounded-xl px-6" disabled={!checked} onClick={() => setConfirm(true)}>Terima pembayaran</Button>
                  <Button size="lg" variant="outline" className="h-[50px] rounded-xl border-line px-6" onClick={() => setRejecting(true)}>Tolak bukti</Button>
                </div>
              )}
              {!rejecting ? <p className="text-[13px] text-muted">Setelah diterima: status jadi &quot;Pembayaran diterima&quot;, pembeli dapat notifikasi, pesanan masuk ke antrean &quot;Perlu pesan kurir&quot;.</p> : null}
            </>
          ) : waBlock}
        </div>
      </div>
      {confirmDialog}
    </section>
  );
}

/** Admin-Verifikasi--terima/--tolak (desktop) · Admin-M-Verifikasi--antrean/--detail (mobile). */
export function VerifyView({ selectedNo }: { selectedNo?: string }) {
  const { f, set, qs } = useFilters();
  const { data, isLoading, error, refetch } = useProofs(f);
  const [q, setQ] = useState(f.q);
  useEffect(() => setQ(f.q), [f.q]);
  useEffect(() => {
    const t = setTimeout(() => { if (q !== f.q) set({ q }); }, 350);
    return () => clearTimeout(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const items = data?.items ?? [];
  const current = selectedNo ?? items[0]?.order_no;
  const searchId = useId();

  const list = isLoading ? (
    <SkeletonList rows={3} slowHint="Memuat antrean… lebih dari 10 detik? Cek koneksi." />
  ) : error ? (
    <div role="alert" className="rounded-2xl border border-line bg-white p-5"><p className="font-bold">Antrean belum bisa dimuat</p><p className="text-sm text-muted">{error instanceof ApiError ? error.message : "Periksa koneksi."}</p><Button size="sm" variant="outline" className="mt-3" onClick={() => refetch()}>Coba lagi</Button></div>
  ) : items.length === 0 ? (
    f.q ? (
      <Empty className="rounded-2xl border border-line bg-white" title={`Tidak ada pesanan “${f.q}”`} description="Cek lagi nomor pesanan, atau cari pakai nama pembeli atau nominal transfer (mis. 255137)."
        action={<Button variant="outline" onClick={() => set({ q: "" })}>Hapus pencarian</Button>} />
    ) : f.status === "menunggu" ? (
      <Empty className="rounded-2xl border border-line bg-white" title="Semua bukti transfer sudah dicek" description="Bukti baru muncul di sini otomatis."
        action={<Button variant="outline" onClick={() => set({ status: "diterima" })}>Lihat yang sudah diterima</Button>} />
    ) : (
      <Empty className="rounded-2xl border border-line bg-white" title="Belum ada data" description={f.status === "diterima" ? "Bukti yang diterima muncul di sini." : "Bukti yang ditolak muncul di sini."} />
    )
  ) : (
    <ul className="space-y-2.5">
      {items.map((p) => (
        <li key={p.id}><ProofCard p={p} status={f.status} active={p.order_no === current} href={`/verifikasi/${p.order_no}${qs}`} /></li>
      ))}
    </ul>
  );

  const searchBox = (
    <div className="relative min-w-0 flex-1 sm:max-w-[340px]">
      <label htmlFor={searchId} className="sr-only">Cari pesanan</label>
      <Search size={18} aria-hidden className="absolute left-3.5 top-1/2 hidden -translate-y-1/2 text-muted lg:block" />
      <input id={searchId} type="search" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder="Cari no. pesanan, nama, atau nominal" className={cn(inputClass, "h-12 lg:pl-10 max-lg:placeholder:text-transparent")} />
      <span aria-hidden className={cn("pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[15px] text-muted lg:hidden", q && "hidden")}>Cari nominal, nama, no. pesanan</span>
    </div>
  );

  return (
    <>
      {/* Mobile */}
      <div className="lg:hidden">
        {selectedNo ? (
          <Detail no={selectedNo} mobile />
        ) : (
          <>
            <MobileTop back="/" title="Verifikasi pembayaran" />
            <div className="space-y-3 px-4 py-4">
              {searchBox}
              <StatusTabs pills value={f.status} waiting={data?.waiting ?? 0} onChange={(s) => set({ status: s })} />
              {list}
            </div>
          </>
        )}
      </div>

      {/* Desktop */}
      <div className="hidden px-8 py-7 lg:block">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-heading text-[36px] leading-none">Verifikasi pembayaran</h1>
          <StatusTabs value={f.status} waiting={data?.waiting ?? 0} onChange={(s) => set({ status: s })} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {searchBox}
          <label className="sr-only" htmlFor={`${searchId}-b`}>Rekening tujuan</label>
          <select id={`${searchId}-b`} value={f.bank} onChange={(e) => set({ bank: e.target.value })} className={cn(inputClass.replace("w-full ", ""), "h-12 w-auto pr-9")}>
            <option value="">Semua rekening</option>
            {data?.banks.map((b) => <option key={b.id} value={b.id}>{b.bank}</option>)}
          </select>
          <label className="sr-only" htmlFor={`${searchId}-s`}>Urutan</label>
          <select id={`${searchId}-s`} value={f.sort} onChange={(e) => set({ sort: e.target.value })} className={cn(inputClass.replace("w-full ", ""), "h-12 w-auto pr-9")}>
            <option value="oldest">Paling lama menunggu</option>
            <option value="newest">Paling baru</option>
          </select>
          <p className="ml-auto text-[14px] text-muted">Tips: cari nominal persis (mis. 255137) untuk mencocokkan mutasi.</p>
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[280px_1fr]">
          <div>{list}</div>
          {current ? <Detail no={current} /> : <div className="hidden lg:block" />}
        </div>
      </div>
    </>
  );
}
