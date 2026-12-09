"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Star, X } from "lucide-react";
import { Button, Chip, ConfirmDialog, Empty, SkeletonList, cn, inputClass, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { uploadFile } from "@/lib/upload";
import type { SellerComplaint, SellerComplaintRow, SellerReview } from "@/lib/seller";
import { InfoNote, SellerTitle } from "./Shell";
import { dayMonth, dayMonthTime } from "./fmt";

const LIABLE: Record<string, string> = { dapur: "refund ditanggung dapur", frosmart: "refund oleh Frosmart", mitra_logistik: "refund oleh mitra logistik" };

function needsReply(c: SellerComplaintRow) {
  return !!c.kitchen_request && !c.kitchen_responded_at && (c.status === "baru" || c.status === "diproses");
}
function chip(c: SellerComplaintRow) {
  if (needsReply(c)) return <Chip tone="yellow">Perlu tanggapan</Chip>;
  if (c.status === "selesai" || c.status === "ditolak") return <Chip tone="neutral">Selesai</Chip>;
  if (c.kitchen_responded_at) return <Chip tone="ice">Ditanggapi</Chip>;
  return <Chip tone="ice">Ditinjau admin</Chip>;
}
const shortNo = (no: string) => no.replace(/^KMP-\d+-/, "KMP-");

export function SellerComplaints() {
  const router = useRouter();
  const sp = useSearchParams();
  const tab = sp.get("tab") === "ulasan" ? "ulasan" : "komplain";
  const selected = sp.get("id");
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["seller-complaints"],
    queryFn: () => api<{ complaints: SellerComplaintRow[]; reviews: SellerReview[]; rating_avg: number; rating_count: number }>("/kitchen/complaints"),
  });
  const go = (q: Record<string, string>) => router.replace(`/penjual/komplain?${new URLSearchParams(q)}`, { scroll: false });
  const need = data?.complaints.filter(needsReply).length ?? 0;
  const active = data?.complaints.find((c) => c.id === selected) ?? null;
  const shown = active ?? data?.complaints[0] ?? null;

  return (
    <>
      <SellerTitle title="Komplain & ulasan" sub="Tentang produk dari dapur ini." showOnMobile />
      <div role="tablist" aria-label="Komplain atau ulasan" className="mb-5 flex gap-2">
        {(["komplain", "ulasan"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => go({ tab: t })}
            className={cn("h-11 rounded-full border px-4 text-[15px] font-semibold", tab === t ? "border-purple-dark bg-purple-dark text-white" : "border-line bg-white")}>
            {t === "komplain" ? `Komplain${need ? ` · ${need}` : ""}` : "Ulasan"}
          </button>
        ))}
      </div>
      {isLoading ? <SkeletonList rows={3} /> : isError || !data ? (
        <Empty title="Belum termuat" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      ) : tab === "ulasan" ? <Reviews items={data.reviews} avg={data.rating_avg} count={data.rating_count} /> : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,370px)_minmax(0,1fr)]">
          <div className={cn("space-y-3", active && "max-lg:hidden")}>
            {data.complaints.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line bg-white px-4 py-5 text-muted">Belum ada komplain tentang produkmu.</p>
            ) : data.complaints.map((c) => (
              <button key={c.id} type="button" onClick={() => go({ id: c.id })}
                className={cn("block w-full rounded-[18px] border-2 bg-white p-4 text-left", shown?.id === c.id ? "lg:border-purple" : "border-line", active?.id === c.id && "border-purple")}>
                <span className="flex items-center justify-between gap-2"><span className="font-mono text-[14px] font-semibold">{shortNo(c.complaint_no)}</span>{chip(c)}</span>
                <span className="mt-1 block font-bold">{c.category}</span>
                <span className="text-[14px] text-muted">{c.order_no} · {c.products}{c.liable_party && !needsReply(c) ? ` · ${LIABLE[c.liable_party] ?? ""}` : ""}</span>
              </button>
            ))}
            <InfoNote>Dapur hanya melihat komplain tentang produknya. Keputusan refund tetap di admin.</InfoNote>
          </div>
          {shown ? (
            <div className={cn(!active && "max-lg:hidden")}>
              <button type="button" onClick={() => go({})} className="mb-3 inline-flex items-center gap-1 font-bold text-purple lg:hidden"><ArrowLeft className="size-4" aria-hidden /> Semua komplain</button>
              <ComplaintDetail key={shown.id} id={shown.id} />
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

function ComplaintDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const textId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: c, isLoading } = useQuery({ queryKey: ["seller-complaint", id], queryFn: () => api<SellerComplaint>(`/kitchen/complaints/${id}`) });
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<{ id: string; url: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (isLoading || !c) return <SkeletonList rows={3} />;
  const open = c.status === "baru" || c.status === "diproses";
  const canReply = open && !!c.kitchen_request;

  const pick = async (files: FileList | null) => {
    if (!files) return;
    setUploading(true);
    for (const f of Array.from(files).slice(0, 3 - photos.length)) {
      try {
        const u = await uploadFile(f, "kitchen_response_photo", { base: "/kitchen" });
        setPhotos((p) => [...p, { id: u.upload_id, url: u.previewUrl }]);
      } catch (e) {
        toast({ tone: "error", title: "Foto gagal diunggah", description: e instanceof ApiError ? e.message : f.name });
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };
  const send = async () => {
    setBusy(true);
    try {
      await api(`/kitchen/complaints/${id}/response`, { method: "POST", body: { response: text, photo_upload_ids: photos.map((p) => p.id) } });
      toast({ title: "Tanggapan terkirim ke admin" });
      setConfirm(false);
      void qc.invalidateQueries({ queryKey: ["seller-complaints"] });
      void qc.invalidateQueries({ queryKey: ["seller-complaint", id] });
    } catch (e) {
      setConfirm(false);
      setErr(e instanceof ApiError ? (e.fields.response ?? e.fields.photos ?? e.message) : "Coba lagi.");
    } finally {
      setBusy(false);
    }
  };
  const allPhotos = [...(c.sealed_photo_url ? [{ url: c.sealed_photo_url, alt: "Foto paket tersegel dari dapur" }] : []), ...c.buyer_photos.map((u, i) => ({ url: u, alt: `Foto pembeli ${i + 1}` }))];

  return (
    <article className="rounded-[18px] border border-line bg-white p-5 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <h2 className="text-[20px] font-bold">{c.complaint_no} · {c.category}</h2>
        {canReply && c.kitchen_due_at && !c.kitchen_responded_at ? <Chip tone="warn">Batas tanggapan {dayMonthTime(c.kitchen_due_at)}</Chip> : chip(c)}
      </header>
      <dl className="divide-y divide-line text-[15px]">
        <div className="grid gap-1 py-2.5 sm:grid-cols-[170px_1fr]"><dt className="text-muted">Pesanan</dt><dd>{c.order_no} · K{c.seq} · {c.products}</dd></div>
        <div className="grid gap-1 py-2.5 sm:grid-cols-[170px_1fr]"><dt className="text-muted">Laporan pembeli</dt><dd>&ldquo;{c.message}&rdquo;</dd></div>
        {c.packed_at || c.sealed_photo_url ? (
          <div className="grid gap-1 py-2.5 sm:grid-cols-[170px_1fr]"><dt className="text-muted">Foto paket tersegel</dt>
            <dd>{c.sealed_photo_url ? `diunggah dapur${c.packed_at ? ` ${dayMonthTime(c.packed_at)}` : ""}` : "tidak ada"}</dd></div>
        ) : null}
        {c.decision ? <div className="grid gap-1 py-2.5 sm:grid-cols-[170px_1fr]"><dt className="text-muted">Keputusan admin</dt><dd>{c.decision}{c.liable_party ? ` · ${LIABLE[c.liable_party] ?? c.liable_party}` : ""}</dd></div> : null}
      </dl>
      {allPhotos.length ? (
        <ul className="mt-2 grid grid-cols-3 gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- presigned GET singkat */}
          {allPhotos.map((p) => <li key={p.url}><a href={p.url} target="_blank" rel="noopener noreferrer"><img src={p.url} alt={p.alt} className="aspect-[2/1] w-full rounded-lg object-cover" /></a></li>)}
        </ul>
      ) : null}
      {c.kitchen_request ? (
        <InfoNote label="CATATAN" tone="yellow" className="mt-4"><b>Admin meminta:</b> {c.kitchen_request}</InfoNote>
      ) : <p className="mt-4 text-[14px] text-muted">Admin sedang meninjau. Kalau perlu kronologi dari dapur, admin akan meminta di sini dan lewat WhatsApp.</p>}

      {c.kitchen_responded_at ? (
        <div className="mt-4 rounded-xl border border-line p-4">
          <p className="text-[14px] font-bold">Tanggapan dapur · {dayMonthTime(c.kitchen_responded_at)}</p>
          <p className="mt-1 whitespace-pre-line">{c.kitchen_response}</p>
          {c.kitchen_response_photos.length ? (
            <ul className="mt-2 flex gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- presigned GET singkat */}
              {c.kitchen_response_photos.map((u, i) => <li key={u}><img src={u} alt={`Foto tanggapan ${i + 1}`} className="size-20 rounded-lg object-cover" /></li>)}
            </ul>
          ) : null}
        </div>
      ) : canReply ? (
        <div className="mt-4">
          <label htmlFor={textId} className="mb-1.5 block font-bold">Tanggapan dapur (hanya dibaca admin)</label>
          <textarea id={textId} rows={3} value={text} onChange={(e) => { setText(e.target.value); setErr(""); }} maxLength={2000}
            aria-invalid={!!err || undefined} className={cn(inputClass, "h-auto py-3")} placeholder="Ceritakan jumlah yang dikemas, kondisi saat dijemput, dll." />
          {err ? <p className="mt-1 text-sm text-danger">{err}</p> : null}
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border-2 border-dashed border-line bg-paper p-3">
            {photos.map((p, i) => (
              <span key={p.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau unggahan */}
                <img src={p.url} alt={`Lampiran ${i + 1}`} className="size-14 rounded-lg object-cover" />
                <button type="button" aria-label={`Hapus lampiran ${i + 1}`} onClick={() => setPhotos((x) => x.filter((y) => y.id !== p.id))}
                  className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-white shadow"><X className="size-3.5" /></button>
              </span>
            ))}
            {photos.length < 3 ? (
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="flex items-center gap-3 text-left">
                <span aria-hidden className="grid size-11 place-items-center rounded-lg bg-purple-soft text-purple"><Plus className="size-5" /></span>
                <span><span className="block font-bold">{uploading ? "Mengunggah…" : "Lampirkan foto tambahan"}</span><span className="text-[14px] text-muted">Opsional · maks. 3 foto</span></span>
              </button>
            ) : null}
            <input ref={fileRef} type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" aria-label="Pilih foto lampiran" onChange={(e) => void pick(e.target.files)} />
          </div>
          <div className="mt-4 flex justify-end">
            <Button disabled={text.trim().length < 10 || uploading} onClick={() => setConfirm(true)}>Kirim tanggapan ke admin</Button>
          </div>
        </div>
      ) : null}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => void send()} loading={busy} title="Kirim tanggapan ke admin?" confirmLabel="Kirim">
        <p>Tanggapan tidak bisa diubah setelah dikirim. Admin memakainya untuk memutuskan refund.</p>
      </ConfirmDialog>
    </article>
  );
}

function Reviews({ items, avg, count }: { items: SellerReview[]; avg: number; count: number }) {
  return (
    <div className="max-w-[860px]">
      <p className="mb-4 text-[15px]"><b className="font-heading text-[28px]">{count ? avg.toFixed(1).replace(".", ",") : "—"}</b> <span className="text-muted">dari {count} ulasan tayang</span></p>
      {items.length === 0 ? <p className="rounded-2xl border border-dashed border-line bg-white px-4 py-5 text-muted">Belum ada ulasan tayang.</p> : (
        <ul className="space-y-3">
          {items.map((r) => (
            <li key={r.id} className="rounded-[18px] border border-line bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-0.5" aria-label={`${r.rating} dari 5 bintang`}>
                  {Array.from({ length: 5 }, (_, i) => <Star key={i} aria-hidden className={cn("size-4", i < r.rating ? "fill-yellow text-yellow" : "text-line")} />)}
                </span>
                <span className="text-[13px] text-muted">{r.buyer_first_name} · {dayMonth(r.created_at)}</span>
              </div>
              <p className="mt-1 font-bold">{r.product_name}</p>
              {r.body ? <p className="mt-1">{r.body}</p> : null}
              {r.tags?.length ? <p className="mt-2 flex flex-wrap gap-1.5">{r.tags.map((t) => <Chip key={t}>{t}</Chip>)}</p> : null}
              {r.admin_reply ? <p className="mt-2 rounded-lg bg-admin-bg px-3 py-2 text-[14px]"><b>Balasan Frosmart:</b> {r.admin_reply}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
