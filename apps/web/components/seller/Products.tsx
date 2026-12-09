"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { Button, Chip, ConfirmDialog, Dialog, Empty, Field, PlaceholderChip, SkeletonList, Switch, cn, inputClass, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { SellerActivity, SellerNewSubmission, SellerProduct } from "@/lib/seller";
import { Thumb } from "./Home";
import { InfoNote, Panel, SellerTitle } from "./Shell";
import { dayMonth, hhmm } from "./fmt";

type Sub = SellerNewSubmission & { distributor_price: number | null; net_weight: string; storage_temp: string };
type Filter = "semua" | "tayang" | "preorder" | "review" | "revisi";

const dist = (n: number | null) => (n ? <>{rupiah(n)}</> : <PlaceholderChip>[HARGA DISTRIBUTOR]</PlaceholderChip>);
const isRevisi = (p: SellerProduct) => !p.pending_id && p.last_submission_status === "ditolak" && !!p.last_reject_reason;

function statusOf(p: SellerProduct): [string, "success" | "yellow" | "warn" | "neutral"] {
  if (p.pending_id) return ["Menunggu review admin", "yellow"];
  if (isRevisi(p)) return ["Perlu revisi", "warn"];
  if (p.status === "tayang") return ["Tayang", "success"];
  return [p.status === "draf" ? "Draf" : "Tidak dijual", "neutral"];
}

/** Stepper stok: simpan otomatis 700 ms setelah berhenti mengetik/menekan. */
function Stepper({ p, threshold, onSaved }: { p: SellerProduct; threshold: number; onSaved: (at: Date) => void }) {
  const toast = useToast();
  const id = useId();
  const [v, setV] = useState(p.stock);
  const saved = useRef(p.stock);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const schedule = (n: number) => {
    const next = Math.min(100000, Math.max(0, n));
    setV(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (next === saved.current) return;
      try {
        await api(`/kitchen/products/${p.id}/stock`, { method: "PATCH", body: { stock: next } });
        saved.current = next;
        onSaved(new Date());
      } catch (e) {
        setV(saved.current);
        toast({ tone: "error", title: `Stok ${p.name} belum tersimpan`, description: e instanceof ApiError ? e.message : "Coba lagi." });
      }
    }, 700);
  };
  return (
    <div>
      <div className="flex h-12 w-[160px] items-center justify-between rounded-xl border-2 border-line bg-white px-1">
        <button type="button" aria-label={`Kurangi stok ${p.name}`} onClick={() => schedule(v - 1)} disabled={v <= 0} className="grid size-10 place-items-center rounded-lg hover:bg-admin-bg disabled:opacity-40"><Minus className="size-4" strokeWidth={3} /></button>
        <label htmlFor={id} className="sr-only">Stok siap kirim {p.name}</label>
        <input id={id} inputMode="numeric" value={v} onChange={(e) => schedule(Number(e.target.value.replace(/\D/g, "") || 0))}
          className="w-14 bg-transparent text-center font-mono text-[17px] font-semibold outline-none" />
        <button type="button" aria-label={`Tambah stok ${p.name}`} onClick={() => schedule(v + 1)} className="grid size-10 place-items-center rounded-lg hover:bg-admin-bg"><Plus className="size-4" strokeWidth={3} /></button>
      </div>
      <StockNote stock={v} preorder={p.preorder_enabled} threshold={threshold} className="mt-1 lg:block max-lg:hidden" />
    </div>
  );
}

function StockNote({ stock, preorder, threshold, className }: { stock: number; preorder: boolean; threshold: number; className?: string }) {
  if (stock === 0) return <p className={cn("text-[13px] font-bold", preorder ? "text-purple" : "text-danger", className)}>{preorder ? "habis · dijual pre-order" : "habis"}</p>;
  if (stock <= threshold) return <p className={cn("text-[13px] font-bold text-warn", className)}>stok menipis</p>;
  return null;
}

function PreorderDialog({ p, onClose, onSaved }: { p: SellerProduct | null; onClose: () => void; onSaved: (at: Date) => void }) {
  const toast = useToast();
  const [f, setF] = useState({ days: "2", quota: "", max: "10" });
  const [err, setErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [hide, setHide] = useState(false);
  useEffect(() => {
    if (p) setF({ days: String(p.preorder_days), quota: p.preorder_weekly_quota == null ? "" : String(p.preorder_weekly_quota), max: String(p.preorder_max_per_order) });
    setErr({});
  }, [p]);
  if (!p) return null;
  const save = async (enabled: boolean) => {
    setBusy(true);
    try {
      await api(`/kitchen/products/${p.id}/preorder`, {
        method: "PATCH", body: { enabled, days: Number(f.days), weekly_quota: f.quota === "" ? null : Number(f.quota), max_per_order: Number(f.max) },
      });
      onSaved(new Date());
      onClose();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErr(e.fields);
      else toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const visible = async (v: boolean) => {
    setBusy(true);
    try {
      await api(`/kitchen/products/${p.id}/visible`, { method: "PATCH", body: { visible: v } });
      toast({ title: v ? `${p.name} dijual lagi` : `${p.name} tidak dijual sementara` });
      setHide(false);
      onSaved(new Date());
      onClose();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Dialog open={!!p && !hide} onClose={onClose} title={`Atur ${p.name}`}
        footer={<><Button variant="ghost" onClick={onClose}>Tutup</Button><Button loading={busy} onClick={() => void save(p.preorder_enabled)}>Simpan pre-order</Button></>}>
        <h3 className="font-bold">Pre-order saat stok habis {p.preorder_enabled ? "(aktif)" : "(mati)"}</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Lama produksi" htmlFor="po-days" error={err["preorder.days"] ?? err.days}>
            <select id="po-days" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} className={inputClass}>
              {Array.from({ length: 14 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d} hari</option>)}
            </select>
          </Field>
          <Field label="Kuota per minggu" htmlFor="po-quota" hint="Kosong = tanpa batas" error={err["preorder.weekly_quota"] ?? err.weekly_quota}>
            <input id="po-quota" inputMode="numeric" value={f.quota} onChange={(e) => setF({ ...f, quota: e.target.value.replace(/\D/g, "") })} className={inputClass} />
          </Field>
          <Field label="Maks. per pesanan" htmlFor="po-max" error={err["preorder.max_per_order"] ?? err.max_per_order}>
            <input id="po-max" inputMode="numeric" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value.replace(/\D/g, "") })} className={inputClass} />
          </Field>
        </div>
        <InfoNote className="mt-3">Pembeli melihat: &ldquo;Stok habis · Pre-order, siap dikirim ±{f.days} hari setelah bayar&rdquo;.</InfoNote>
        <h3 className="mt-5 font-bold">Info, foto & harga distributor</h3>
        <p className="text-[14px] text-muted">Perubahan dicek admin dulu sebelum tayang.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link href={`/penjual/produk/${p.id}`} className="inline-flex h-10 items-center rounded-[10px] border border-line px-3 font-bold">{p.pending_id ? "Lihat pengajuan" : "Ajukan perubahan"}</Link>
          {p.status === "tayang"
            ? <Button variant="ghost" onClick={() => setHide(true)}>Berhenti jual</Button>
            : <Button variant="soft" loading={busy} onClick={() => void visible(true)}>Jual lagi</Button>}
        </div>
      </Dialog>
      <ConfirmDialog open={hide} onClose={() => setHide(false)} onConfirm={() => void visible(false)} loading={busy} title={`Berhenti jual ${p.name}?`} confirmLabel="Berhenti jual">
        <p>Produk disembunyikan dari toko. Pesanan yang sudah masuk tetap harus dikemas. Kamu bisa menjualnya lagi kapan saja.</p>
      </ConfirmDialog>
    </>
  );
}

function PreorderSwitch({ p, onSaved }: { p: SellerProduct; onSaved: (at: Date) => void }) {
  const toast = useToast();
  const [on, setOn] = useState(p.preorder_enabled);
  const [busy, setBusy] = useState(false);
  const toggle = async (v: boolean) => {
    setOn(v);
    setBusy(true);
    try {
      await api(`/kitchen/products/${p.id}/preorder`, {
        method: "PATCH", body: { enabled: v, days: p.preorder_days, weekly_quota: p.preorder_weekly_quota, max_per_order: p.preorder_max_per_order },
      });
      onSaved(new Date());
    } catch (e) {
      setOn(!v);
      toast({ tone: "error", title: "Pre-order belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  return <Switch checked={on} disabled={busy} onChange={(v) => void toggle(v)} label={`Pre-order ${p.name}`} labelHidden />;
}

export function SellerProducts() {
  const qc = useQueryClient();
  const toast = useToast();
  const thId = useId();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["seller-products"],
    queryFn: () => api<{ items: SellerProduct[]; new_submissions: Sub[] }>("/kitchen/products"),
  });
  const act = useQuery({ queryKey: ["seller-activity"], queryFn: () => api<{ items: SellerActivity[]; low_stock_threshold: number }>("/kitchen/products/activity") });
  const [filter, setFilter] = useState<Filter>("semua");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [atur, setAtur] = useState<SellerProduct | null>(null);
  const [threshold, setThreshold] = useState("");
  const [cancel, setCancel] = useState<Sub | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (act.data) setThreshold(String(act.data.low_stock_threshold)); }, [act.data]);
  const th = act.data?.low_stock_threshold ?? 5;

  const saved = (at: Date) => {
    setSavedAt(at);
    void qc.invalidateQueries({ queryKey: ["seller-products"] });
    void qc.invalidateQueries({ queryKey: ["seller-activity"] });
    void qc.invalidateQueries({ queryKey: ["seller-home"] });
  };
  const saveThreshold = async () => {
    const n = Number(threshold);
    if (!Number.isInteger(n) || n < 0 || n > 1000 || n === th) return;
    try {
      await api("/kitchen/settings", { method: "PATCH", body: { low_stock_threshold: n } });
      saved(new Date());
    } catch (e) {
      toast({ tone: "error", title: "Batas stok belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
  };
  const cancelSubmission = async () => {
    if (!cancel) return;
    setBusy(true);
    try {
      await api(`/kitchen/submissions/${cancel.id}`, { method: "DELETE" });
      toast({ title: "Pengajuan dibatalkan" });
      setCancel(null);
      saved(new Date());
    } catch (e) {
      toast({ tone: "error", title: "Tidak bisa dibatalkan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <SellerTitle title="Produk & stok"
      sub={<span className="max-lg:hidden">Stok dan pre-order bisa diatur langsung. Produk baru dan perubahan harga distributor/foto dicek admin dulu.</span>}
      action={<Link href="/penjual/produk/baru" className="inline-flex h-12 items-center rounded-xl bg-purple px-5 font-bold text-white max-lg:hidden">+ Ajukan produk baru</Link>} />
  );
  if (isLoading) return <>{header}<SkeletonList rows={4} /></>;
  if (isError || !data) return <>{header}<Empty title="Gagal memuat produk" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} /></>;

  const items = data.items;
  const subs = data.new_submissions;
  const counts: Record<Filter, number> = {
    semua: items.length + subs.length,
    tayang: items.filter((p) => p.status === "tayang").length,
    preorder: items.filter((p) => p.preorder_enabled).length,
    review: items.filter((p) => p.pending_id).length + subs.filter((s) => s.status === "menunggu").length,
    revisi: items.filter(isRevisi).length + subs.filter((s) => s.status === "ditolak").length,
  };
  const shown = items.filter((p) => filter === "semua" || (filter === "tayang" && p.status === "tayang") || (filter === "preorder" && p.preorder_enabled)
    || (filter === "review" && !!p.pending_id) || (filter === "revisi" && isRevisi(p)));
  const shownSubs = subs.filter((s) => filter === "semua" || (filter === "review" && s.status === "menunggu") || (filter === "revisi" && s.status === "ditolak"));
  const FILTERS: [Filter, string][] = [["semua", "Semua"], ["tayang", "Tayang"], ["preorder", "Pre-order aktif"], ["review", "Menunggu review"], ["revisi", "Perlu revisi"]];
  const subChip = (s: Sub) => s.status === "ditolak" ? <Chip tone="warn">Perlu revisi</Chip> : <Chip tone="yellow">Menunggu review admin</Chip>;

  return (
    <>
      {header}
      <InfoNote className="mb-4 lg:hidden">Stok & pre-order tersimpan otomatis.</InfoNote>
      <div className="mb-4 flex flex-wrap items-center gap-2 max-lg:hidden">
        {FILTERS.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={filter === v} onClick={() => setFilter(v)}
            className={cn("h-11 rounded-full border px-4 text-[15px] font-semibold", filter === v ? "border-purple-dark bg-purple-dark text-white" : "border-line bg-white")}>
            {l} · {counts[v]}
          </button>
        ))}
        <span className="ml-auto text-[14px] text-muted" aria-live="polite">Perubahan tersimpan otomatis{savedAt ? ` · ${hhmm(savedAt)}` : ""}</span>
      </div>

      {counts.semua === 0 ? (
        <Empty title="Belum ada produk" description="Ajukan produk pertamamu. Produk tampil di toko setelah disetujui admin Frosmart."
          action={<Link href="/penjual/produk/baru" className="inline-flex h-11 items-center rounded-xl bg-purple px-4 font-bold text-white">+ Ajukan produk baru</Link>} />
      ) : (
        <>
          {/* Desktop: tabel */}
          <div className="overflow-hidden rounded-[18px] border border-line bg-white max-lg:hidden">
            <table className="w-full text-left text-[15px]">
              <thead className="border-b border-line text-[14px] text-muted">
                <tr><th className="px-5 py-3 font-semibold">Produk</th><th className="px-3 py-3 font-semibold">Harga distributor</th><th className="px-3 py-3 font-semibold">Stok siap kirim</th>
                  <th className="px-3 py-3 font-semibold">Pre-order saat habis</th><th className="px-3 py-3 font-semibold">Status</th><th className="px-5 py-3"><span className="sr-only">Aksi</span></th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((p) => {
                  const [label, tone] = statusOf(p);
                  return (
                    <tr key={p.id}>
                      <td className="px-5 py-3"><span className="flex items-center gap-3"><Thumb src={p.image} size={54} /><span>
                        <span className="block font-bold">{p.name}</span><span className="text-[13px] text-muted">{[p.net_weight, p.storage_temp].filter(Boolean).join(" · ")}</span></span></span></td>
                      <td className="px-3 py-3"><span className="block font-mono font-semibold">{dist(p.distributor_price)}</span><span className="text-[13px] text-muted">per pak</span></td>
                      <td className="px-3 py-3"><Stepper key={`${p.id}-${p.version}`} p={p} threshold={th} onSaved={saved} /></td>
                      <td className="px-3 py-3"><span className="flex items-center gap-2"><PreorderSwitch key={`${p.id}-${p.preorder_enabled}`} p={p} onSaved={saved} />
                        <span className="text-[14px] text-muted">{p.preorder_enabled ? `produksi ${p.preorder_days} hari` : "mati"}</span></span></td>
                      <td className="px-3 py-3"><Chip tone={tone}>{label}</Chip>{isRevisi(p) ? <p className="mt-1 max-w-[220px] text-[13px] text-warn">{p.last_reject_reason}</p> : null}</td>
                      <td className="px-5 py-3 text-right"><button type="button" onClick={() => setAtur(p)} className="font-bold text-purple underline">Atur</button></td>
                    </tr>
                  );
                })}
                {shownSubs.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3"><span className="flex items-center gap-3"><Thumb src={s.image} size={54} /><span>
                      <span className="block font-bold">{s.name || "Tanpa nama"}</span><span className="text-[13px] text-muted">{[s.net_weight, s.storage_temp].filter(Boolean).join(" · ")}</span></span></span></td>
                    <td className="px-3 py-3"><span className="block font-mono font-semibold">{dist(s.distributor_price)}</span><span className="text-[13px] text-muted">per pak</span></td>
                    <td className="px-3 py-3 text-muted">—</td><td className="px-3 py-3 text-muted">—</td>
                    <td className="px-3 py-3">{subChip(s)}{s.status === "ditolak" && s.reject_reason ? <p className="mt-1 max-w-[220px] text-[13px] text-warn">{s.reject_reason}</p> : null}</td>
                    <td className="px-5 py-3 text-right">
                      <Link href={`/penjual/produk/pengajuan/${s.id}`} className="font-bold text-purple underline">{s.status === "ditolak" ? "Lihat catatan" : "Lihat"}</Link>
                      {s.status === "menunggu" ? <button type="button" onClick={() => setCancel(s)} className="ml-3 text-[14px] text-danger underline">Batalkan</button> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* HP: kartu */}
          <ul className="space-y-3 lg:hidden">
            {items.map((p) => {
              const [label, tone] = statusOf(p);
              return (
                <li key={p.id} className="rounded-[18px] border border-line bg-white p-4">
                  <button type="button" onClick={() => setAtur(p)} className="flex w-full items-center gap-3 text-left">
                    <Thumb src={p.image} size={52} />
                    <span className="min-w-0 flex-1"><span className="block font-bold">{p.name}</span><span className="text-[14px] text-muted">distributor {dist(p.distributor_price)}/pak</span></span>
                    {label !== "Tayang" ? <Chip tone={tone}>{label}</Chip> : null}
                  </button>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <StockNote stock={p.stock} preorder={p.preorder_enabled} threshold={th} className="text-[15px]" />
                    {p.stock > th ? <span className="text-muted">Stok siap kirim</span> : null}
                    <Stepper key={`${p.id}-${p.version}`} p={p} threshold={th} onSaved={saved} />
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                    <span>Pre-order saat habis{p.preorder_enabled ? <span className="text-muted"> · {p.preorder_days} hari</span> : null}</span>
                    <PreorderSwitch key={`${p.id}-${p.preorder_enabled}`} p={p} onSaved={saved} />
                  </div>
                </li>
              );
            })}
            {subs.map((s) => (
              <li key={s.id}>
                <Link href={`/penjual/produk/pengajuan/${s.id}`} className="flex items-center gap-3 rounded-[18px] border border-line bg-white/70 p-4">
                  <Thumb src={s.image} size={52} />
                  <span className="min-w-0 flex-1"><span className="block font-bold text-muted">{s.name || "Tanpa nama"}</span><span className="text-[14px] text-muted">distributor {dist(s.distributor_price)}/pak</span></span>
                  {subChip(s)}
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/penjual/produk/baru" className="mt-4 flex h-14 items-center justify-center rounded-xl border-2 border-purple font-bold text-purple lg:hidden">+ Ajukan produk baru</Link>
        </>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel title="Cara kerja stok & pre-order" id="cara-h">
          <InfoNote className="mt-2">
            Isi stok yang <b>sudah beku dan siap dikirim</b>. Saat stok 0: kalau pre-order aktif, pembeli tetap bisa memesan dan membayar penuh, lalu kamu memasak sesuai lama produksi. Kalau mati, produk tampil &ldquo;Stok habis&rdquo;.
          </InfoNote>
          <div className="mt-4 flex items-center justify-between gap-3">
            <label htmlFor={thId}>Ingatkan saya lewat WA kalau stok di bawah</label>
            <input id={thId} inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value.replace(/\D/g, ""))} onBlur={() => void saveThreshold()}
              className={cn(inputClass, "h-12 w-24 text-center")} />
          </div>
        </Panel>
        <Panel title="Riwayat perubahan" id="riwayat-h">
          {act.data?.items.length ? (
            <ul className="divide-y divide-line">
              {act.data.items.map((a) => (
                <li key={a.id} className="grid grid-cols-[110px_1fr] gap-3 py-2.5 text-[15px]">
                  <span className="font-mono text-[13px] text-muted">{dayMonth(a.created_at)} {hhmm(a.created_at)}</span>
                  <span>{a.actor_type === "sistem" ? "Sistem" : a.actor_name} · {a.message}</span>
                </li>
              ))}
            </ul>
          ) : <p className="py-3 text-muted">Belum ada perubahan.</p>}
        </Panel>
      </div>

      <PreorderDialog p={atur} onClose={() => setAtur(null)} onSaved={saved} />
      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} onConfirm={() => void cancelSubmission()} loading={busy} tone="danger" title="Batalkan pengajuan?" confirmLabel="Batalkan pengajuan">
        <p>Pengajuan <b>{cancel?.name}</b> ditarik dan tidak akan ditinjau admin.</p>
      </ConfirmDialog>
    </>
  );
}
