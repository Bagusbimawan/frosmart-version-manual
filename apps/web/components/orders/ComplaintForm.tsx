"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button, UploadError, cn, inputClass, rupiah, shortDateTime, useToast } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { api, ApiError } from "@/lib/api-client";
import { uploadFile, type Uploaded } from "@/lib/upload";

export interface ComplaintFormData {
  order_no: string;
  categories: string[];
  window_hours: number;
  response_hours: number;
  shipments: { seq: number; kitchen_name: string; delivered_at: string | null; eligible: boolean; reason?: string;
    items: { id: string; name: string; qty: number; unit_price: number }[] }[];
}

/** Form "Laporkan masalah" (docs/flow.md §6). Belum ada mockup: dibuat sederhana dengan gaya yang sama. */
export function ComplaintForm({ d }: { d: ComplaintFormData }) {
  const router = useRouter();
  const toast = useToast();
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const first = d.shipments.find((s) => s.eligible);
  const [seq, setSeq] = useState<number | null>(first?.seq ?? null);
  const [category, setCategory] = useState("");
  const [items, setItems] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [tempS, setTempS] = useState("");
  const [photos, setPhotos] = useState<Uploaded[]>([]);
  const [uploading, setUploading] = useState(false);
  const [upErr, setUpErr] = useState<{ name: string; reason: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const ship = d.shipments.find((s) => s.seq === seq);

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    setUpErr(null);
    setUploading(true);
    for (const f of Array.from(files).slice(0, 3 - photos.length)) {
      try {
        const u = await uploadFile(f, "complaint_photo");
        setPhotos((p) => [...p, u]);
      } catch (e) {
        setUpErr({ name: f.name, reason: e instanceof ApiError ? e.message.replace(`${f.name}: `, "") : "Unggahan gagal." });
        break;
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!seq) e.shipment_seq = "Pilih kiriman yang bermasalah.";
    if (!category) e.category = "Pilih masalahnya.";
    if (message.trim().length < 10) e.message = "Ceritakan masalahnya (minimal 10 karakter).";
    if (!photos.length) e.photos = "Lampirkan 1–3 foto kemasan atau produk.";
    const t = tempS.trim() ? Number(tempS.replace("−", "-").replace(",", ".")) : null;
    if (t !== null && Number.isNaN(t)) e.temp_reported = "Tulis suhu seperti −4 atau −10,5.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSending(true);
    try {
      const r = await api<{ complaint_no: string }>(`/orders/${d.order_no}/complaints`, {
        method: "POST", body: { shipment_seq: seq, category, message: message.trim(), temp_reported: t, item_ids: items, photo_upload_ids: photos.map((p) => p.upload_id) },
      });
      toast({ title: "Laporan terkirim", description: `${r.complaint_no} · ditanggapi paling lambat 1×24 jam.` });
      router.push(`/pesanan/${d.order_no}`);
      router.refresh();
    } catch (err) {
      setSending(false);
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else toast({ tone: "error", title: "Laporan belum terkirim", description: err instanceof ApiError ? err.message : "Coba lagi." });
    }
  };

  const Err = ({ k }: { k: string }) => (errors[k] ? <p id={`${id}-${k}`} className="mt-1.5 text-sm text-danger">{errors[k]}</p> : null);

  return (
    <>
      <MobileBackHeader title="Laporkan masalah" backHref={`/pesanan/${d.order_no}`} />
      <div className="mx-auto max-w-[760px] px-4 pb-16 pt-4 sm:px-6 sm:pt-10">
        <nav aria-label="Lokasi" className="hidden text-[14px] text-muted sm:block">
          <Link href="/pesanan" className="hover:underline">Pesanan saya</Link> / <Link href={`/pesanan/${d.order_no}`} className="font-bold text-purple hover:underline">{d.order_no}</Link>
        </nav>
        <h1 className="font-heading mt-2 hidden text-[38px] leading-none sm:block">Laporkan masalah</h1>
        <p className="mt-2 text-[15px] text-muted">Laporan bisa dikirim sampai {d.window_hours / 24}×24 jam setelah paket diterima. Tim Frosmart menanggapi paling lambat {d.response_hours / 24}×24 jam.</p>

        {!first ? (
          <div className="mt-5 rounded-2xl border border-line bg-white p-5">
            <p className="font-bold">Belum ada kiriman yang bisa dilaporkan</p>
            <ul className="mt-2 list-disc pl-5 text-[15px] text-muted">
              {d.shipments.length ? d.shipments.map((s) => <li key={s.seq}>Kiriman {s.seq} ({s.kitchen_name}): {s.reason}</li>) : <li>Laporan bisa dibuat setelah paket sampai.</li>}
            </ul>
            <Link href={`/pesanan/${d.order_no}`} className="mt-4 inline-flex h-11 items-center rounded-[11px] border border-ink/80 px-4 font-bold">Kembali ke pesanan</Link>
          </div>
        ) : (
          <div className="mt-5 space-y-5 rounded-2xl border border-line bg-white p-5 sm:p-6">
            <fieldset aria-describedby={errors.shipment_seq ? `${id}-shipment_seq` : undefined}>
              <legend className="mb-2 text-[15px] font-bold">Kiriman yang bermasalah</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {d.shipments.map((s) => (
                  <label key={s.seq} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3.5", seq === s.seq ? "border-2 border-purple bg-[#fbfaff] p-[13px]" : "border-line", !s.eligible && "cursor-not-allowed opacity-60")}>
                    <input type="radio" name={`${id}-ship`} disabled={!s.eligible} checked={seq === s.seq} onChange={() => { setSeq(s.seq); setItems([]); }} className="mt-1 accent-purple" />
                    <span className="text-[15px]">
                      <b>Kiriman {s.seq} · {s.kitchen_name}</b>
                      <span className="block text-[13px] text-muted">{s.eligible ? (s.delivered_at ? `Diterima ${shortDateTime(s.delivered_at)}` : "") : s.reason}</span>
                    </span>
                  </label>
                ))}
              </div>
              <Err k="shipment_seq" />
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-[15px] font-bold">Masalahnya</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-describedby={errors.category ? `${id}-category` : undefined}>
                {d.categories.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={category === c} onClick={() => setCategory(c)}
                    className={cn("rounded-full border px-3.5 py-2 text-[14px] font-bold", category === c ? "border-purple bg-purple-soft text-purple" : "border-line")}>{c}</button>
                ))}
              </div>
              <Err k="category" />
            </fieldset>

            {ship ? (
              <fieldset>
                <legend className="mb-2 text-[15px] font-bold">Produk yang terdampak <span className="font-normal text-muted">(boleh lebih dari satu)</span></legend>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {ship.items.map((it) => (
                    <li key={it.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3.5 py-3 text-[15px]">
                        <input type="checkbox" checked={items.includes(it.id)} onChange={(e) => setItems(e.target.checked ? [...items, it.id] : items.filter((x) => x !== it.id))} className="size-[18px] accent-purple" />
                        <span className="flex-1">{it.name} · {it.qty} pak</span>
                        <span className="text-muted">{rupiah(it.unit_price * it.qty)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            ) : null}

            <div>
              <label htmlFor={`${id}-m`} className="mb-1.5 block text-[15px] font-bold">Ceritakan yang terjadi</label>
              <textarea id={`${id}-m`} rows={4} value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} aria-invalid={!!errors.message}
                placeholder="Misalnya: paket sampai jam 15.40, siomay sudah lembek dan ice gel sudah cair." className={cn(inputClass, "h-auto py-2.5")} />
              <Err k="message" />
            </div>

            <div>
              <label htmlFor={`${id}-t`} className="mb-1.5 block text-[15px] font-bold">Suhu yang kamu lihat <span className="font-normal text-muted">(opsional, dari termometer)</span></label>
              <div className="flex items-center gap-2">
                <input id={`${id}-t`} inputMode="decimal" value={tempS} onChange={(e) => setTempS(e.target.value)} placeholder="−4" aria-invalid={!!errors.temp_reported}
                  className={cn(inputClass.replace("w-full ", ""), "num w-[120px]")} />
                <span className="font-bold">°C</span>
              </div>
              <Err k="temp_reported" />
            </div>

            <div>
              <p className="mb-1.5 text-[15px] font-bold">Foto kemasan &amp; produk <span className="font-normal text-muted">(1–3 foto)</span></p>
              <input ref={fileRef} id={`${id}-f`} type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple className="sr-only" onChange={(e) => onFiles(e.target.files)} />
              <div className="flex flex-wrap gap-3">
                {photos.map((p) => (
                  <div key={p.upload_id} className="relative size-24 overflow-hidden rounded-xl">
                    {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau lokal */}
                    <img src={p.previewUrl} alt={`Foto ${p.name}`} className="size-full object-cover" />
                    <button type="button" aria-label={`Hapus foto ${p.name}`} onClick={() => setPhotos(photos.filter((x) => x !== p))}
                      className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-ink/70 text-white"><X size={13} /></button>
                  </div>
                ))}
                {photos.length < 3 ? (
                  <label htmlFor={`${id}-f`} className={cn("grid size-24 cursor-pointer place-items-center rounded-xl border border-dashed text-center text-[13px] font-bold text-purple", errors.photos ? "border-danger" : "border-[#c9c4d2]", uploading && "pointer-events-none opacity-60")}>
                    {uploading ? "Mengunggah…" : "+ Foto"}
                  </label>
                ) : null}
              </div>
              <Err k="photos" />
              {upErr ? <div className="mt-3"><UploadError fileName={upErr.name} reason={upErr.reason} hint="Gunakan JPG/PNG. Kamera HP: pilih “Paling kompatibel”." onPickAgain={() => fileRef.current?.click()} /></div> : null}
            </div>

            <p className="rounded-xl bg-ice px-4 py-3 text-[14px] text-ice-ink">Kalau disetujui, refund ditransfer ke rekening di <Link href="/akun/profil" className="font-bold underline">Profil</Link>. Pastikan nomor rekeningmu sudah benar.</p>
            <Button block size="lg" className="h-[52px] rounded-xl" loading={sending} disabled={uploading} onClick={submit}>Kirim laporan</Button>
          </div>
        )}
      </div>
    </>
  );
}
