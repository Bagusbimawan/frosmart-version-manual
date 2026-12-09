"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { Button, Empty, SkeletonList, Switch, cn, inputClass, shortDateTime, useToast } from "@frosmart/ui";
import { InfoNote } from "./Shell";
import { api, ApiError } from "@/lib/api-client";
import { uploadFile } from "@/lib/upload";
import { InfoBox } from "@/components/auth/AuthShell";
import type { ProductPayload, SellerImage } from "@/lib/seller";

type Mode = { kind: "new" } | { kind: "product"; id: string } | { kind: "submission"; id: string };

interface Loaded {
  values: FormValues;
  images: SellerImage[];
  notice?: React.ReactNode;
  productName?: string;
}

interface FormValues {
  category_id: string; name: string; description: string; ingredients: string; cooking_guide: string; storage_guide: string;
  price: string; distributor_price: string; stock: string; max_per_order: string; net_weight: string; contents: string; ship_weight_kg: string;
  storage_temp: string; shelf_life: string; box_size: "kecil" | "sedang" | "besar"; pirt_no: string; halal_no: string; status: "tayang" | "draf";
  min_order: string; po_enabled: boolean; po_days: string; po_quota: string; po_max: string;
}

const EMPTY: FormValues = {
  category_id: "", name: "", description: "", ingredients: "", cooking_guide: "", storage_guide: "", price: "", distributor_price: "", stock: "", max_per_order: "10",
  net_weight: "", contents: "", ship_weight_kg: "", storage_temp: "−18 °C", shelf_life: "", box_size: "kecil", pirt_no: "", halal_no: "", status: "tayang",
  min_order: "1", po_enabled: false, po_days: "2", po_quota: "", po_max: "10",
};

function fromPayload(p: Partial<ProductPayload> & Record<string, unknown>): FormValues {
  const s = (v: unknown) => (v == null ? "" : String(v));
  return {
    category_id: p.category_id ? String(p.category_id) : "", name: s(p.name), description: s(p.description), ingredients: s(p.ingredients),
    cooking_guide: s(p.cooking_guide), storage_guide: s(p.storage_guide), price: p.price ? String(p.price) : "",
    distributor_price: p.distributor_price ? String(p.distributor_price) : "", stock: s(p.stock),
    max_per_order: p.max_per_order ? String(p.max_per_order) : "10", net_weight: s(p.net_weight), contents: s(p.contents),
    ship_weight_kg: p.ship_weight_grams ? String(Number(p.ship_weight_grams) / 1000).replace(".", ",") : "", storage_temp: s(p.storage_temp) || "−18 °C",
    shelf_life: s(p.shelf_life), box_size: (p.box_size as FormValues["box_size"]) || "kecil", pirt_no: s(p.pirt_no ?? ""), halal_no: s(p.halal_no ?? ""),
    status: p.status === "draf" ? "draf" : "tayang",
    min_order: p.min_order ? String(p.min_order) : "1",
    po_enabled: !!(p.preorder?.enabled ?? p.preorder_enabled), po_days: String(p.preorder?.days ?? p.preorder_days ?? 2),
    po_quota: s(p.preorder?.weekly_quota ?? p.preorder_weekly_quota ?? ""), po_max: String(p.preorder?.max_per_order ?? p.preorder_max_per_order ?? 10),
  };
}

async function load(mode: Mode): Promise<Loaded> {
  if (mode.kind === "new") return { values: EMPTY, images: [] };
  if (mode.kind === "submission") {
    const r = await api<{ status: string; reject_reason: string | null; created_at: string; payload: ProductPayload; images: SellerImage[] }>(`/kitchen/submissions/${mode.id}`);
    return {
      values: fromPayload(r.payload as unknown as Record<string, unknown>), images: r.images,
      notice: r.status === "ditolak"
        ? <InfoBox tone="danger"><b>Ditolak admin:</b> {r.reject_reason}. Perbaiki lalu ajukan ulang.</InfoBox>
        : r.status === "menunggu" ? <InfoBox>Diajukan {shortDateTime(r.created_at)}, sedang ditinjau admin. Kamu masih bisa mengubahnya.</InfoBox> : undefined,
    };
  }
  const r = await api<{ product: Record<string, unknown>; images: SellerImage[]; pending: { created_at: string; payload: ProductPayload; images: SellerImage[] } | null }>(`/kitchen/products/${mode.id}`);
  if (r.pending) {
    return {
      values: { ...fromPayload(r.pending.payload as unknown as Record<string, unknown>), stock: String(r.product.stock ?? "") }, images: r.pending.images, productName: String(r.product.name),
      notice: <InfoBox>Perubahan yang diajukan {shortDateTime(r.pending.created_at)} sedang ditinjau admin. Toko masih menampilkan versi lama. Kamu bisa mengubah pengajuan ini.</InfoBox>,
    };
  }
  return { values: fromPayload(r.product), images: r.images, productName: String(r.product.name) };
}

const TEMPS = ["−18 °C", "−20 °C", "−22 °C", "−25 °C"];
const DRAFT_KEY = "fm-seller-draft-new";

function Field({ id, label, hint, error, optional, children }: { id: string; label: string; hint?: string; error?: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-bold">{label}{optional ? <span className="font-normal text-muted"> (opsional)</span> : null}</label>
      {children}
      {error ? <p id={`${id}-e`} className="mt-1.5 text-sm text-danger">{error}</p> : hint ? <p className="mt-1.5 text-[13px] text-muted">{hint}</p> : null}
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[18px] border border-line bg-white p-5 sm:p-6">
      <h2 className="mb-4 text-[18px] font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Form({ mode, initial, categories }: { mode: Mode; initial: Loaded; categories: { id: number; name: string }[] }) {
  const id = useId();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState<FormValues>(() => {
    if (mode.kind !== "new" || typeof window === "undefined") return initial.values;
    try { return { ...initial.values, ...(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") as Partial<FormValues>) }; } catch { return initial.values; }
  });
  const [images, setImages] = useState<SellerImage[]>(initial.images);
  const [uploading, setUploading] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [draftAt, setDraftAt] = useState<Date | null>(null);
  const set = <K extends keyof FormValues>(k: K, val: FormValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const isNew = mode.kind !== "product";

  // Draf otomatis (produk baru): disimpan di perangkat ini, tanpa foto.
  useEffect(() => {
    if (mode.kind !== "new") return;
    const t = setTimeout(() => { localStorage.setItem(DRAFT_KEY, JSON.stringify(v)); setDraftAt(new Date()); }, 800);
    return () => clearTimeout(t);
  }, [v, mode.kind]);

  const pick = async (files: FileList | null) => {
    if (!files) return;
    const list = Array.from(files).slice(0, 5 - images.length);
    for (const f of list) {
      setUploading((n) => n + 1);
      try {
        const u = await uploadFile(f, "product_image", { base: "/kitchen" });
        setImages((xs) => [...xs, { upload_id: u.upload_id, url: u.previewUrl }]);
      } catch (e) {
        toast({ tone: "error", title: "Foto gagal diunggah", description: e instanceof ApiError ? e.message : f.name });
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const kg = Number(v.ship_weight_kg.replace(/[^\d.,]/g, "").replace(",", "."));
    const body = {
      category_id: Number(v.category_id) || 0, name: v.name, description: v.description, ingredients: v.ingredients, cooking_guide: v.cooking_guide,
      storage_guide: v.storage_guide, price: Number(v.price.replace(/\D/g, "")) || 0,
      distributor_price: Number(v.distributor_price.replace(/\D/g, "")) || null, stock: Number(v.stock) || 0, max_per_order: Number(v.max_per_order) || 10,
      min_order: Number(v.min_order) || 1,
      net_weight: v.net_weight, contents: v.contents, ship_weight_grams: Number.isFinite(kg) ? Math.round(kg * 1000) : 0, storage_temp: v.storage_temp,
      shelf_life: v.shelf_life, box_size: v.box_size, pirt_no: v.pirt_no, halal_no: v.halal_no, status: v.status, image_upload_ids: images.map((i) => i.upload_id),
      ...(isNew ? { preorder: { enabled: v.po_enabled, days: Number(v.po_days) || 2, weekly_quota: v.po_quota === "" ? null : Number(v.po_quota), max_per_order: Number(v.po_max) || 10 } } : {}),
    };
    setBusy(true);
    setErrors({});
    try {
      const path = mode.kind === "new" ? "/kitchen/products" : mode.kind === "product" ? `/kitchen/products/${mode.id}` : `/kitchen/submissions/${mode.id}`;
      await api(path, { method: mode.kind === "new" ? "POST" : "PUT", body });
      if (mode.kind === "new") localStorage.removeItem(DRAFT_KEY);
      toast({ title: "Terkirim ke admin", description: "Admin cek foto, info & harga distributor maks. 2 hari kerja." });
      await qc.invalidateQueries({ queryKey: ["seller-products"] });
      router.push("/penjual/produk");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        const fields = Object.fromEntries(Object.entries(err.fields).map(([k, m]) => [k.replace(/^preorder\./, "po_"), m]));
        setErrors(fields);
        const first = Object.keys(fields)[0];
        document.getElementById(`${id}-${first === "ship_weight_grams" ? "ship" : first}`)?.focus();
        toast({ tone: "error", title: "Ada isian yang perlu diperbaiki" });
      } else toast({ tone: "error", title: "Belum terkirim", description: err instanceof ApiError ? err.message : "Coba lagi." });
      setBusy(false);
    }
  };

  const inp = (k: keyof FormValues, extra = "") => ({
    id: `${id}-${k}`, value: v[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(k, e.target.value as never),
    "aria-invalid": !!errors[k] || undefined, "aria-describedby": errors[k] ? `${id}-${k}-e` : undefined, className: cn(inputClass, "h-12", extra),
  });
  const num = (k: keyof FormValues, extra = "") => ({ ...inp(k, extra), inputMode: "numeric" as const, onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value.replace(/\D/g, "") as never) });
  const area = (k: keyof FormValues) => ({ ...inp(k), className: cn(inputClass, "min-h-[80px] py-3") });

  return (
    <form onSubmit={submit} noValidate className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_355px]">
      <div className="space-y-5">
        {initial.notice}
        <Card title="Foto produk">
          <p className="-mt-3 mb-4 text-[14px] text-muted">Minimal 1 foto, latar polos, cahaya terang. Admin boleh merapikan foto sebelum tayang.</p>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {images.map((im, i) => (
              <li key={im.upload_id} className={cn("relative aspect-square overflow-hidden rounded-xl bg-line", i === 0 && "ring-2 ring-purple")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau unggahan */}
                <img src={im.url} alt={`Foto ${i + 1}${i === 0 ? " (utama)" : ""}`} className="absolute inset-0 size-full object-cover" />
                <button type="button" onClick={() => setImages((xs) => xs.filter((x) => x.upload_id !== im.upload_id))} aria-label={`Hapus foto ${i + 1}`}
                  className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-white/90 text-ink shadow"><X size={15} aria-hidden /></button>
              </li>
            ))}
            {Array.from({ length: Math.max(0, 5 - images.length - uploading) }, (_, i) => (
              <li key={`slot-${i}`}>
                <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading > 0}
                  className={cn("grid aspect-square w-full place-items-center rounded-xl border-2 border-dashed bg-paper text-center text-[14px] text-muted", errors.images ? "border-danger" : "border-line hover:border-purple")}>
                  <span><Plus className="mx-auto mb-1 size-5 text-purple" aria-hidden />{uploading && i === 0 ? "Mengunggah…" : "Tambah foto"}</span>
                </button>
              </li>
            ))}
          </ul>
          <input ref={fileRef} id={`${id}-images`} type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple className="sr-only" aria-label="Pilih foto produk"
            onChange={(e) => void pick(e.target.files)} />
          {errors.images ? <p className="mt-2 text-sm text-danger">{errors.images}</p> : null}
        </Card>

        <Card title="Info produk">
          <div className="space-y-4">
            <Field id={`${id}-name`} label="Nama produk" error={errors.name}><input {...inp("name")} maxLength={60} placeholder="Contoh: Bakso Urat 500 gr" /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${id}-category_id`} label="Kategori" error={errors.category_id}>
                <select {...inp("category_id", "w-full")}>
                  <option value="">Pilih kategori</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field id={`${id}-contents`} label="Isi"><input {...inp("contents")} placeholder="Contoh: ±20 butir" /></Field>
            </div>
            <Field id={`${id}-description`} label="Deskripsi & rasa" error={errors.description}><textarea {...area("description")} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={`${id}-ingredients`} label="Komposisi"><textarea {...area("ingredients")} /></Field>
              <Field id={`${id}-cooking_guide`} label="Cara masak"><textarea {...area("cooking_guide")} /></Field>
            </div>
          </div>
        </Card>

        <Card title={isNew ? "Harga distributor & stok" : "Harga distributor"}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id={`${id}-distributor_price`} label="Harga distributor per pak" error={errors.distributor_price} hint="Harga yang dibayar Frosmart ke dapur. Final setelah disepakati admin.">
              <input {...num("distributor_price", "font-mono")} value={v.distributor_price ? Number(v.distributor_price).toLocaleString("id-ID") : ""} placeholder="35.000" />
            </Field>
            {isNew ? <Field id={`${id}-stock`} label="Stok awal siap kirim" error={errors.stock}><input {...num("stock")} placeholder="30" /></Field> : null}
            <Field id={`${id}-min_order`} label="Minimal pesan" error={errors.min_order}><input {...num("min_order")} /></Field>
          </div>
          {!isNew ? <p className="mt-3 text-[13px] text-muted">Stok dan pre-order diatur langsung dari daftar Produk & stok.</p> : null}
        </Card>

        {isNew ? (
          <Card title="Pre-order">
            <div className={cn("flex items-center justify-between gap-4 rounded-xl border-2 p-4", v.po_enabled ? "border-purple bg-purple-soft/40" : "border-line")}>
              <div><p className="font-bold">Terima pre-order saat stok habis</p><p className="text-[14px] text-muted">Pembeli bayar penuh di awal, kamu produksi setelah pesanan diteruskan admin.</p></div>
              <Switch checked={v.po_enabled} onChange={(x) => set("po_enabled", x)} label="Terima pre-order saat stok habis" labelHidden />
            </div>
            {v.po_enabled ? (
              <>
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <Field id={`${id}-po_days`} label="Lama produksi" hint="Dihitung sejak pembayaran terverifikasi." error={errors.po_days}>
                    <select {...inp("po_days", "w-full")}>{Array.from({ length: 14 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d} hari</option>)}</select>
                  </Field>
                  <Field id={`${id}-po_quota`} label="Kuota pre-order per minggu" hint="Pre-order ditutup otomatis kalau kuota penuh." error={errors.po_weekly_quota}><input {...num("po_quota")} placeholder="40" /></Field>
                  <Field id={`${id}-po_max`} label="Maks. per pesanan" error={errors.po_max_per_order}><input {...num("po_max")} /></Field>
                </div>
                <InfoNote className="mt-4">Pembeli melihat: &ldquo;Stok habis · Pre-order, siap dikirim ±{v.po_days} hari setelah bayar&rdquo;. Admin bisa mengubah atau mematikan pengaturan ini.</InfoNote>
              </>
            ) : null}
          </Card>
        ) : null}

        <Card title="Kemasan & simpan">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id={`${id}-net_weight`} label="Berat bersih"><input {...inp("net_weight")} placeholder="500 gr" /></Field>
            <Field id={`${id}-ship`} label="Berat dengan kemasan" error={errors.ship_weight_grams}>
              <input id={`${id}-ship`} value={v.ship_weight_kg} onChange={(e) => set("ship_weight_kg", e.target.value)} inputMode="decimal" placeholder="0,6 kg"
                aria-invalid={!!errors.ship_weight_grams || undefined} className={cn(inputClass, "h-12")} />
            </Field>
            <Field id={`${id}-storage_temp`} label="Suhu simpan">
              <select {...inp("storage_temp", "w-full")}>{Array.from(new Set([...TEMPS, v.storage_temp])).map((t) => <option key={t}>{t}</option>)}</select>
            </Field>
          </div>
        </Card>

        <Card title="Sertifikat">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-pirt_no`} label="Nomor PIRT" error={errors.pirt_no}><input {...inp("pirt_no", "font-mono")} placeholder="Nomor PIRT dari dinas kesehatan" /></Field>
            <Field id={`${id}-halal_no`} label="Nomor sertifikat halal"><input {...inp("halal_no", "font-mono")} placeholder="Kosongkan jika belum ada" /></Field>
          </div>
        </Card>
      </div>

      <aside className="space-y-5 lg:sticky lg:top-6">
        <section className="rounded-[18px] border border-line bg-white p-5">
          <h2 className="border-b border-line pb-3 text-[18px] font-bold">Alur persetujuan</h2>
          <ol className="divide-y divide-line text-[15px]">
            {["Dapur mengajukan produk & harga distributor", "Admin cek foto, info, sertifikat & sepakati harga (maks. 2 hari kerja)", "Admin menentukan harga jual di toko, lalu produk tayang"].map((t, i) => (
              <li key={t} className="flex gap-3 py-2.5"><span className="font-mono font-semibold text-purple">{i + 1}</span>{t}</li>
            ))}
          </ol>
        </section>
        <section className="space-y-3 rounded-[18px] border border-line bg-white p-5 max-lg:sticky max-lg:bottom-[72px] max-lg:z-10">
          <Button type="submit" block size="lg" className="h-12 rounded-xl" loading={busy} disabled={uploading > 0}>Kirim ke admin</Button>
          {mode.kind === "new" ? (
            <Button type="button" variant="outline" block className="h-12 rounded-xl" onClick={() => {
              localStorage.setItem(DRAFT_KEY, JSON.stringify(v)); setDraftAt(new Date()); toast({ title: "Draf tersimpan di perangkat ini", description: "Foto perlu diunggah ulang saat melanjutkan." });
            }}>Simpan sebagai draf</Button>
          ) : <Link href="/penjual/produk" className="flex h-12 items-center justify-center rounded-xl border border-line font-bold">Batal</Link>}
          {draftAt ? <p className="text-[13px] text-muted" aria-live="polite">Draf tersimpan otomatis {`${String(draftAt.getHours()).padStart(2, "0")}.${String(draftAt.getMinutes()).padStart(2, "0")}`}</p> : null}
        </section>
      </aside>
    </form>
  );
}

export function SellerProductForm({ mode }: { mode: Mode }) {
  const key = mode.kind === "new" ? "new" : `${mode.kind}-${mode.id}`;
  const data = useQuery({ queryKey: ["seller-form", key], queryFn: () => load(mode), staleTime: 0, gcTime: 0 });
  const cats = useQuery({ queryKey: ["seller-products"], queryFn: () => api<{ categories: { id: number; name: string }[] }>("/kitchen/products") });
  if (data.isLoading || cats.isLoading) return <SkeletonList rows={5} />;
  if (data.isError || !data.data) return <Empty title="Produk tidak ditemukan" description="Mungkin sudah dihapus atau bukan milik dapurmu." action={<Link href="/penjual/produk" className="font-bold text-purple">Kembali ke produk</Link>} />;
  return <Form key={key} mode={mode} initial={data.data} categories={cats.data?.categories ?? []} />;
}
