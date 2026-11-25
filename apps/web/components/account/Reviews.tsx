"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Star, X } from "lucide-react";
import { Button, Chip, Empty, Rating, UploadError, cn, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { dayMonthWIB } from "@/lib/time";
import { uploadFile, type Uploaded } from "@/lib/upload";
import type { MyReview, PendingReview } from "@/lib/types";

function StarInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="sr-only">{label}</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer">
            <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} className="peer sr-only" />
            <span className="sr-only">{n} bintang</span>
            <Star aria-hidden size={34} className={cn("rounded peer-focus-visible:outline-2 peer-focus-visible:outline-purple", n <= value ? "fill-[#f5a524] text-[#f5a524]" : "fill-line text-line")} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function PendingCard({ item, tags }: { item: PendingReview; tags: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rating, setRating] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<Uploaded[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<{ name: string; reason: string } | null>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    setUploadErr(null);
    setUploading(true);
    for (const f of Array.from(files).slice(0, 3 - photos.length)) {
      try {
        const u = await uploadFile(f, "review_photo");
        setPhotos((p) => [...p, u]);
      } catch (e) {
        setUploadErr({ name: f.name, reason: e instanceof ApiError ? e.message.replace(`${f.name}: `, "") : "Unggahan gagal." });
        break;
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };

  const submit = async () => {
    if (!rating) { setError("Pilih bintang dulu."); return; }
    setError("");
    setSending(true);
    try {
      const r = await api<{ message: string }>("/reviews", {
        method: "POST", body: { order_item_id: item.order_item_id, rating, tags: picked, body, photo_upload_ids: photos.map((p) => p.upload_id) },
      });
      toast({ title: "Ulasan terkirim", description: r.message });
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? Object.values(e.fields)[0] ?? e.message : "Gagal mengirim. Coba lagi.");
      setSending(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-h`} className="rounded-2xl border border-[#f0c94d] bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 id={`${id}-h`} className="text-[17px] font-bold">Menunggu ulasan</h2>
        <span className="num text-[13px] font-semibold text-yellow-ink">{item.order_no}</span>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-line">{item.image_url ? <Image src={item.image_url} alt="" fill sizes="56px" className="object-cover" /> : null}</span>
        <div>
          <p className="font-bold">{item.product_name}</p>
          <p className="text-sm text-muted">{item.kitchen_name}{item.delivered_at ? ` · diterima ${dayMonthWIB(item.delivered_at)}` : ""}</p>
        </div>
      </div>
      <div className="mt-3"><StarInput value={rating} onChange={setRating} label={`Nilai ${item.product_name}`} /></div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Pilih yang sesuai">
        {tags.map((t) => {
          const on = picked.includes(t);
          return (
            <button key={t} type="button" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== t) : [...picked, t])}
              className={cn("rounded-full border px-3 py-1.5 text-[13px] font-bold", on ? "border-purple bg-purple-soft text-purple" : "border-line")}>{t}</button>
          );
        })}
      </div>
      <label htmlFor={`${id}-b`} className="sr-only">Ulasan</label>
      <textarea id={`${id}-b`} rows={3} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="Ceritakan rasa, tekstur, dan kondisi saat tiba"
        className="mt-3 w-full rounded-xl border border-line p-3 text-[15px] focus:border-purple focus:outline-none" />
      {photos.length ? (
        <ul className="mt-2 flex gap-2">
          {photos.map((p) => (
            <li key={p.upload_id} className="relative size-16 overflow-hidden rounded-lg">
              {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau lokal (blob:) */}
              <img src={p.previewUrl} alt={`Foto ulasan ${p.name}`} className="size-full object-cover" />
              <button type="button" aria-label={`Hapus foto ${p.name}`} onClick={() => setPhotos(photos.filter((x) => x !== p))}
                className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-ink/70 text-white"><X size={12} /></button>
            </li>
          ))}
        </ul>
      ) : null}
      {uploadErr ? <div className="mt-3"><UploadError fileName={uploadErr.name} reason={uploadErr.reason} hint="Gunakan JPG/PNG. Kamera HP: pilih “Paling kompatibel”." onPickAgain={() => fileRef.current?.click()} /></div> : null}
      {error ? <p className="mt-2 text-sm text-danger" role="alert">{error}</p> : null}
      <div className="mt-3 flex items-center justify-between gap-3">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple className="sr-only" id={`${id}-f`} onChange={(e) => onFiles(e.target.files)} />
        <label htmlFor={`${id}-f`} aria-disabled={photos.length >= 3}
          className={cn("cursor-pointer rounded-xl border border-dashed border-[#bdb8c8] px-4 py-2.5 text-sm font-bold", (photos.length >= 3 || uploading) && "pointer-events-none opacity-50")}>
          {uploading ? "Mengunggah…" : `+ Foto (maks 3)`}
        </label>
        <Button onClick={submit} loading={sending}>Kirim ulasan</Button>
      </div>
    </section>
  );
}

/** Akun--ulasan.jpg / Akun-M--ulasan.jpg */
export function MyReviews({ pending, sent, tags }: { pending: PendingReview[]; sent: MyReview[]; tags: string[] }) {
  return (
    <div className="space-y-4 px-4 py-4 sm:space-y-5 sm:px-0 sm:py-0">
      <h1 className="font-heading hidden text-[34px] sm:block">Ulasan saya</h1>
      {pending.map((p) => <PendingCard key={p.order_item_id} item={p} tags={tags} />)}
      <section className="rounded-2xl border border-line bg-white p-4 sm:p-5" aria-labelledby="terkirim-h">
        <h2 id="terkirim-h" className="border-b border-line pb-2 text-[17px] font-bold">Ulasan terkirim</h2>
        {sent.length === 0 ? (
          <Empty title="Belum ada ulasan" description="Ulasan bisa ditulis setelah pesanan diterima." />
        ) : (
          <ul className="divide-y divide-line">
            {sent.map((r) => (
              <li key={r.id} className="flex gap-3 py-3">
                <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-line">{r.image_url ? <Image src={r.image_url} alt="" fill sizes="48px" className="object-cover" /> : null}</span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">{r.product_name}</span>
                    <Rating value={r.rating} size={12} showValue={false} />
                    {r.status === "tinjau" ? <Chip tone="yellow" className="px-2 py-0.5">Dicek admin</Chip> : null}
                    {r.status === "disembunyikan" ? <Chip tone="neutral" className="px-2 py-0.5">Disembunyikan</Chip> : null}
                  </p>
                  <p className="text-[15px]">{r.body || <span className="text-muted">(tanpa teks)</span>}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
