"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, X } from "lucide-react";
import { Button, Empty, SkeletonList, cn, inputClass, shortDateTime, useToast } from "@frosmart/ui";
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
}

const EMPTY: FormValues = {
  category_id: "", name: "", description: "", ingredients: "", cooking_guide: "", storage_guide: "", price: "", distributor_price: "", stock: "", max_per_order: "10",
  net_weight: "", contents: "", ship_weight_kg: "", storage_temp: "−18 °C", shelf_life: "", box_size: "kecil", pirt_no: "", halal_no: "", status: "tayang",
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

function Field({ id, label, hint, error, optional, children }: { id: string; label: string; hint?: string; error?: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">{label}{optional ? <span className="font-normal text-muted"> (opsional)</span> : null}</label>
      {children}
      {error ? <p id={`${id}-e`} className="mt-1.5 text-sm text-danger">{error}</p> : hint ? <p className="mt-1.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function Form({ mode, initial, categories }: { mode: Mode; initial: Loaded; categories: { id: number; name: string }[] }) {
  const id = useId();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState<FormValues>(initial.values);
  const [images, setImages] = useState<SellerImage[]>(initial.images);
  const [uploading, setUploading] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof FormValues>(k: K, val: FormValues[K]) => setV((p) => ({ ...p, [k]: val }));
  const isNew = mode.kind !== "product";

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
    const kg = Number(v.ship_weight_kg.replace(",", "."));
    const body = {
      category_id: Number(v.category_id) || 0, name: v.name, description: v.description, ingredients: v.ingredients, cooking_guide: v.cooking_guide,
      storage_guide: v.storage_guide, price: Number(v.price.replace(/\D/g, "")) || 0,
      distributor_price: Number(v.distributor_price.replace(/\D/g, "")) || null, stock: Number(v.stock) || 0, max_per_order: Number(v.max_per_order) || 0,
      net_weight: v.net_weight, contents: v.contents, ship_weight_grams: Number.isFinite(kg) ? Math.round(kg * 1000) : 0, storage_temp: v.storage_temp,
      shelf_life: v.shelf_life, box_size: v.box_size, pirt_no: v.pirt_no, halal_no: v.halal_no, status: v.status, image_upload_ids: images.map((i) => i.upload_id),
    };
    setBusy(true);
    setErrors({});
    try {
      const path = mode.kind === "new" ? "/kitchen/products" : mode.kind === "product" ? `/kitchen/products/${mode.id}` : `/kitchen/submissions/${mode.id}`;
      await api(path, { method: mode.kind === "new" ? "POST" : "PUT", body });
      toast({ title: "Terkirim ke admin", description: "Perubahan tampil di toko setelah disetujui tim Frosmart." });
      await qc.invalidateQueries({ queryKey: ["seller-products"] });
      router.push("/penjual/produk");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        setErrors(err.fields);
        const first = Object.keys(err.fields)[0];
        document.getElementById(`${id}-${first === "ship_weight_grams" ? "ship" : first}`)?.focus();
        toast({ tone: "error", title: "Ada isian yang perlu diperbaiki" });
      } else toast({ tone: "error", title: "Belum terkirim", description: err instanceof ApiError ? err.message : "Coba lagi." });
      setBusy(false);
    }
  };

  const inp = (k: keyof FormValues, extra = "") => ({
    id: `${id}-${k}`, value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(k, e.target.value as never),
    "aria-invalid": !!errors[k] || undefined, "aria-describedby": errors[k] ? `${id}-${k}-e` : undefined, className: cn(inputClass, "h-12", extra),
  });
  const area = (k: keyof FormValues) => ({ ...inp(k), className: cn(inputClass, "min-h-[96px] py-3") });

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      {initial.notice}
      <InfoBox>Isian ini dikirim ke admin Frosmart untuk ditinjau. Produk di toko baru berubah setelah disetujui. {isNew ? "" : "Stok diubah langsung dari daftar produk."}</InfoBox>

      <section className="rounded-2xl border border-line bg-white p-4 sm:p-6">
        <h2 className="label-mono mb-4 text-muted">Foto produk</h2>
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {images.map((im, i) => (
            <li key={im.upload_id} className="relative aspect-square overflow-hidden rounded-xl bg-line">
              {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau unggahan */}
              <img src={im.url} alt={`Foto ${i + 1}`} className="absolute inset-0 size-full object-cover" />
              {i === 0 ? <span className="absolute left-1.5 top-1.5 rounded-full bg-ink/80 px-2 py-0.5 text-[11px] font-bold text-white">Utama</span> : null}
              <button type="button" onClick={() => setImages((xs) => xs.filter((x) => x.upload_id !== im.upload_id))} aria-label={`Hapus foto ${i + 1}`}
                className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-white/90 text-ink shadow"><X size={15} aria-hidden /></button>
            </li>
          ))}
          {images.length + uploading < 5 ? (
            <li>
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading > 0}
                className={cn("grid aspect-square w-full place-items-center rounded-xl border border-dashed bg-paper text-center text-[13px] text-muted", errors.images ? "border-danger" : "border-[#d9cf9f]")}>
                <span><ImagePlus className="mx-auto mb-1 size-6 text-purple" aria-hidden />{uploading ? "Mengunggah…" : "Tambah foto"}</span>
              </button>
            </li>
          ) : null}
        </ul>
        <input ref={fileRef} id={`${id}-images`} type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple className="sr-only" aria-label="Pilih foto produk"
          onChange={(e) => void pick(e.target.files)} />
        {errors.images ? <p className="mt-2 text-sm text-danger">{errors.images}</p> : <p className="mt-2 text-xs text-muted">Maks. 5 foto, JPG/PNG/WEBP maks. 5 MB. Foto pertama jadi foto utama. Foto terang, produk terlihat jelas.</p>}
      </section>

      <section className="rounded-2xl border border-line bg-white p-4 sm:p-6">
        <h2 className="label-mono mb-4 text-muted">Info produk</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id={`${id}-name`} label="Nama produk" error={errors.name}><input {...inp("name")} maxLength={60} placeholder="Contoh: Dimsum Ayam isi 20" /></Field>
          <Field id={`${id}-category_id`} label="Kategori" error={errors.category_id}>
            <select {...inp("category_id", "w-full")}>
              <option value="">Pilih kategori</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field id={`${id}-distributor_price`} label="Harga distributor (Rp)" error={errors.distributor_price} hint="Harga jual dapurmu ke Frosmart, sesuai kerja sama. Ini yang dibayarkan ke dapur saat pencairan.">
            <input {...inp("distributor_price", "font-mono")} inputMode="numeric" placeholder="38000" onChange={(e) => set("distributor_price", e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field id={`${id}-price`} label="Usulan harga jual (Rp)" error={errors.price} hint="Harga ke pembeli, minimal Rp5.000. Harga akhir ditetapkan Frosmart saat menyetujui.">
            <input {...inp("price", "font-mono")} inputMode="numeric" placeholder="45000" onChange={(e) => set("price", e.target.value.replace(/\D/g, ""))} />
          </Field>
          {isNew ? (
            <Field id={`${id}-stock`} label="Stok awal" error={errors.stock}>
              <input {...inp("stock", "font-mono")} inputMode="numeric" placeholder="20" onChange={(e) => set("stock", e.target.value.replace(/\D/g, ""))} />
            </Field>
          ) : null}
          <Field id={`${id}-net_weight`} label="Berat bersih" optional><input {...inp("net_weight")} placeholder="Contoh: 500 gr" /></Field>
          <Field id={`${id}-contents`} label="Isi per kemasan" optional><input {...inp("contents")} placeholder="Contoh: 20 pcs" /></Field>
          <Field id={`${id}-max_per_order`} label="Maks. per pesanan" error={errors.max_per_order}>
            <input {...inp("max_per_order", "font-mono")} inputMode="numeric" onChange={(e) => set("max_per_order", e.target.value.replace(/\D/g, ""))} />
          </Field>
        </div>
        <div className="mt-4 space-y-4">
          <Field id={`${id}-description`} label="Deskripsi" error={errors.description} hint="Minimal 20 karakter: rasa, bahan utama, keunggulan."><textarea {...area("description")} /></Field>
          <Field id={`${id}-ingredients`} label="Komposisi" optional><textarea {...area("ingredients")} /></Field>
          <Field id={`${id}-cooking_guide`} label="Cara memasak" optional><textarea {...area("cooking_guide")} /></Field>
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-white p-4 sm:p-6">
        <h2 className="label-mono mb-4 text-muted">Pengiriman & penyimpanan</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id={`${id}-ship`} label="Berat kirim dengan kemasan (kg)" error={errors.ship_weight_grams} hint="Untuk menghitung ongkir. Contoh: 0,6">
            <input id={`${id}-ship`} value={v.ship_weight_kg} onChange={(e) => set("ship_weight_kg", e.target.value.replace(/[^\d.,]/g, ""))} inputMode="decimal"
              aria-invalid={!!errors.ship_weight_grams || undefined} className={cn(inputClass, "h-12 font-mono")} placeholder="0,6" />
          </Field>
          <Field id={`${id}-box_size`} label="Ukuran box" error={errors.box_size}>
            <select {...inp("box_size", "w-full")}>
              <option value="kecil">Kecil</option><option value="sedang">Sedang</option><option value="besar">Besar</option>
            </select>
          </Field>
          <Field id={`${id}-storage_temp`} label="Suhu simpan"><input {...inp("storage_temp")} /></Field>
          <Field id={`${id}-shelf_life`} label="Masa simpan" optional><input {...inp("shelf_life")} placeholder="Contoh: 3 bulan di freezer" /></Field>
        </div>
        <div className="mt-4"><Field id={`${id}-storage_guide`} label="Cara penyimpanan" optional><textarea {...area("storage_guide")} /></Field></div>
      </section>

      <section className="rounded-2xl border border-line bg-white p-4 sm:p-6">
        <h2 className="label-mono mb-4 text-muted">Izin & sertifikat</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id={`${id}-pirt_no`} label="Nomor PIRT" error={errors.pirt_no} hint="Wajib untuk produk yang langsung dijual."><input {...inp("pirt_no", "font-mono")} /></Field>
          <Field id={`${id}-halal_no`} label="Nomor sertifikat halal" optional><input {...inp("halal_no", "font-mono")} /></Field>
        </div>
      </section>

      <fieldset className="rounded-2xl border border-line bg-white p-4 sm:p-6">
        <legend className="sr-only">Setelah disetujui</legend>
        <p className="label-mono mb-3 text-muted">Setelah disetujui admin</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {([["tayang", "Langsung dijual", "Produk tampil di toko dan bisa dibeli."], ["draf", "Simpan dulu", "Belum tampil. Jual nanti dari daftar produk."]] as const).map(([val, t, d]) => (
            <label key={val} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3", v.status === val ? "border-purple bg-purple-soft" : "border-line")}>
              <input type="radio" name={`${id}-status`} value={val} checked={v.status === val} onChange={() => set("status", val)} className="mt-1 accent-purple" />
              <span><b className="block">{t}</b><span className="text-sm text-muted">{d}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="sticky bottom-[72px] z-10 -mx-4 flex gap-2 border-t border-line bg-white/95 px-4 py-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        <Link href="/penjual/produk" className="inline-flex h-12 items-center rounded-xl border border-ink/80 px-4 font-bold hover:bg-bg">Batal</Link>
        <Button type="submit" size="lg" className="h-12 flex-1 rounded-xl md:flex-none" loading={busy} disabled={uploading > 0}>Kirim ke admin</Button>
      </div>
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
