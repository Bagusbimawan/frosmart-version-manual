"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImageOff } from "lucide-react";
import { Button, Chip, ConfirmDialog, Empty, SkeletonList, cn, inputClass, rupiah, shortDateTime, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { SellerNewSubmission, SellerProduct } from "@/lib/seller";

function Thumb({ src }: { src: string }) {
  return (
    <span className="relative block size-16 shrink-0 overflow-hidden rounded-xl bg-line sm:size-[72px]">
      {src
        // eslint-disable-next-line @next/next/no-img-element -- foto publik dari storage
        ? <img src={src} alt="" className="absolute inset-0 size-full object-cover" />
        : <ImageOff className="absolute inset-0 m-auto size-5 text-muted" aria-hidden />}
    </span>
  );
}

function StockEditor({ p, onSaved }: { p: SellerProduct; onSaved: () => void }) {
  const id = useId();
  const toast = useToast();
  const [v, setV] = useState(String(p.stock));
  const [busy, setBusy] = useState(false);
  const dirty = v !== String(p.stock);
  const save = async () => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 100000) {
      toast({ tone: "error", title: "Stok tidak valid", description: "Isi angka 0–100.000." });
      return;
    }
    setBusy(true);
    try {
      await api(`/kitchen/products/${p.id}/stock`, { method: "PATCH", body: { stock: n } });
      toast({ title: `Stok ${p.name} jadi ${n}` });
      onSaved();
    } catch (e) {
      toast({ tone: "error", title: "Stok belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }} className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm font-bold">Stok</label>
      <input id={id} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} inputMode="numeric"
        className={cn(inputClass.replace("w-full", ""), "h-10 w-24 px-2 text-center font-mono", p.stock <= 5 && p.status === "tayang" && "border-warn")} />
      {dirty ? <Button type="submit" size="sm" loading={busy}>Simpan</Button> : null}
    </form>
  );
}

function statusChip(p: SellerProduct) {
  if (p.pending_id) return <Chip tone="yellow">Perubahan menunggu persetujuan</Chip>;
  if (p.status === "tayang") return <Chip tone="success">Dijual</Chip>;
  return <Chip tone="neutral">Tidak dijual</Chip>;
}

export function SellerProducts() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["seller-products"],
    queryFn: () => api<{ items: SellerProduct[]; new_submissions: SellerNewSubmission[] }>("/kitchen/products"),
  });
  const [hide, setHide] = useState<SellerProduct | null>(null);
  const [cancel, setCancel] = useState<SellerNewSubmission | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["seller-products"] });

  const setVisible = async (p: SellerProduct, visible: boolean) => {
    setBusy(true);
    try {
      await api(`/kitchen/products/${p.id}/visible`, { method: "PATCH", body: { visible } });
      toast({ title: visible ? `${p.name} dijual lagi` : `${p.name} tidak dijual sementara` });
      setHide(null);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const cancelSubmission = async () => {
    if (!cancel) return;
    setBusy(true);
    try {
      await api(`/kitchen/submissions/${cancel.id}`, { method: "DELETE" });
      toast({ title: "Pengajuan dibatalkan" });
      setCancel(null);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Tidak bisa dibatalkan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) return <SkeletonList rows={4} />;
  if (isError || !data) return <Empty title="Gagal memuat produk" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />;
  const subs = data.new_submissions;

  return (
    <>
      {subs.length ? (
        <section aria-labelledby="baru-h" className="mb-6">
          <h2 id="baru-h" className="mb-2 text-lg font-bold">Pengajuan produk baru</h2>
          <ul className="space-y-2">
            {subs.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-white p-3 sm:p-4">
                <Thumb src={s.image} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{s.name || "Tanpa nama"}</p>
                  <p className="text-sm text-muted">{rupiah(s.price)} · diajukan {shortDateTime(s.created_at)}</p>
                  {s.status === "ditolak"
                    ? <p className="mt-1 text-sm text-danger"><b>Ditolak:</b> {s.reject_reason}</p>
                    : <Chip tone="yellow" className="mt-1">Menunggu persetujuan admin</Chip>}
                </div>
                <div className="flex gap-2 max-sm:w-full">
                  <Link href={`/penjual/produk/pengajuan/${s.id}`} className="inline-flex h-9 items-center rounded-[10px] border border-ink/80 px-3 text-sm font-bold hover:bg-bg">
                    {s.status === "ditolak" ? "Perbaiki & ajukan ulang" : "Ubah"}
                  </Link>
                  {s.status === "menunggu" ? <Button size="sm" variant="ghost" className="text-danger" onClick={() => setCancel(s)}>Batalkan</Button> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data.items.length === 0 ? (
        <Empty title="Belum ada produk" description="Ajukan produk pertamamu. Produk tampil di toko setelah disetujui admin Frosmart."
          action={<Link href="/penjual/produk/baru" className="inline-flex h-11 items-center rounded-xl bg-purple px-4 font-bold text-white">+ Ajukan produk</Link>} />
      ) : (
        <ul className="space-y-2">
          {data.items.map((p) => (
            <li key={p.id} className="rounded-2xl border border-line bg-white p-3 sm:p-4">
              <div className="flex gap-3">
                <Thumb src={p.image} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <p className="min-w-0 font-bold">{p.name}</p>
                    {statusChip(p)}
                  </div>
                  <p className="text-sm text-muted">{p.category_name} · {p.distributor_price ? `harga distributor ${rupiah(p.distributor_price)} · ` : ""}dijual {rupiah(p.price)}{p.net_weight ? ` · ${p.net_weight}` : ""} · terjual {p.sold_count}</p>
                  {!p.pending_id && p.last_submission_status === "ditolak" && p.last_reject_reason
                    ? <p className="mt-1 text-sm text-danger"><b>Perubahan terakhir ditolak:</b> {p.last_reject_reason}</p> : null}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3">
                <StockEditor key={`${p.id}-${p.stock}`} p={p} onSaved={refresh} />
                <div className="flex flex-wrap gap-2">
                  <Link href={`/penjual/produk/${p.id}`} className="inline-flex h-9 items-center rounded-[10px] border border-ink/80 px-3 text-sm font-bold hover:bg-bg">
                    {p.pending_id ? "Lihat pengajuan" : "Ubah produk"}
                  </Link>
                  {p.status === "tayang"
                    ? <Button size="sm" variant="ghost" onClick={() => setHide(p)}>Berhenti jual</Button>
                    : <Button size="sm" variant="soft" loading={busy} onClick={() => void setVisible(p, true)}>Jual lagi</Button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog open={!!hide} onClose={() => setHide(null)} onConfirm={() => hide && void setVisible(hide, false)} loading={busy}
        title={`Berhenti jual ${hide?.name ?? ""}?`} confirmLabel="Berhenti jual">
        <p>Produk disembunyikan dari toko dan tidak bisa dibeli. Pesanan yang sudah masuk tetap harus disiapkan. Kamu bisa menjualnya lagi kapan saja.</p>
      </ConfirmDialog>
      <ConfirmDialog open={!!cancel} onClose={() => setCancel(null)} onConfirm={() => void cancelSubmission()} loading={busy} tone="danger"
        title="Batalkan pengajuan?" confirmLabel="Batalkan pengajuan">
        <p>Pengajuan <b>{cancel?.name}</b> ditarik dan tidak akan ditinjau admin.</p>
      </ConfirmDialog>
    </>
  );
}
