"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Button, Empty, PlaceholderChip, SkeletonList, UploadError, cn, inputClass, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { Product, ProductDetail, ProductList } from "@/lib/types";
import { uploadAdmin } from "@/lib/upload";
import { useSave } from "@/lib/useSave";
import { MobileTop } from "./Shell";
import { withBase } from "@/lib/base-path";

const digits = (s: string) => s.replace(/\D/g, "");
const dotted = (n: number | string) => digits(String(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const sel = (w = "") => cn(inputClass.replace("w-full ", ""), "h-12 pr-9", w);

/** Pengingat pengajuan produk dari portal penjual yang menunggu persetujuan. */
function SubmissionsNotice() {
  const { data } = useQuery({ queryKey: ["badges"], queryFn: () => api<{ submissions: number }>("/badges"), staleTime: 10_000 });
  if (!data?.submissions) return null;
  return (
    <Link href="/produk/pengajuan" className="mt-4 flex items-center justify-between gap-3 rounded-[14px] border border-[#f0c94d] bg-yellow-soft px-4 py-3 text-[15px] hover:brightness-[.98]">
      <span><b>{data.submissions} pengajuan produk</b> dari dapur menunggu persetujuan.</span>
      <span className="shrink-0 font-bold text-purple">Tinjau</span>
    </Link>
  );
}

export function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}
      className={cn("relative h-[26px] w-[42px] shrink-0 rounded-full transition-colors disabled:opacity-50", on ? "bg-purple" : "bg-[#dcd8e3]")}>
      <span className={cn("absolute left-0 top-[3px] size-5 rounded-full bg-white shadow transition-transform", on ? "translate-x-[19px]" : "translate-x-[3px]")} />
    </button>
  );
}

function payload(p: Product, images: string[]) {
  return {
    version: p.version, kitchen_id: p.kitchen_id || null, category_id: p.category_id, name: p.name, description: p.description, ingredients: p.ingredients,
    cooking_guide: p.cooking_guide, storage_guide: p.storage_guide, price: p.price, distributor_price: p.distributor_price || null, stock: p.stock, max_per_order: p.max_per_order, net_weight: p.net_weight,
    contents: p.contents, ship_weight_grams: p.ship_weight_grams, storage_temp: p.storage_temp, shelf_life: p.shelf_life, box_size: p.box_size,
    pirt_no: p.pirt_no ?? "", halal_no: p.halal_no ?? "", status: p.status, image_upload_ids: images,
    min_order: p.min_order || 1,
    preorder: { enabled: !!p.preorder_enabled, days: p.preorder_days || 3, weekly_quota: p.preorder_weekly_quota || null, max_per_order: p.preorder_max_per_order || p.max_per_order || 10 },
  };
}

function QuickEdit({ id, list, onDone }: { id: string; list: ProductList; onDone: () => void }) {
  const fid = useId();
  const { data, isLoading } = useQuery({ queryKey: ["product", id], queryFn: () => api<ProductDetail>(`/products/${id}`) });
  const [p, setP] = useState<Product | null>(null);
  const { save, errors, busy } = useSave();
  useEffect(() => { if (data) setP(data.product); }, [data]);
  if (isLoading || !p || !data) return <div className="rounded-[18px] border border-line bg-white p-5"><SkeletonList rows={4} /></div>;
  const E = ({ k }: { k: string }) => (errors[k] ? <p className="mt-1 text-[13px] text-danger">{errors[k]}</p> : null);
  return (
    <section aria-label="Edit produk" className="rounded-[18px] border border-line bg-white p-5">
      <div className="flex items-center justify-between"><h2 className="text-[17px] font-bold">Edit produk</h2><span className="truncate pl-2 text-[13px] text-muted">{data.product.name}</span></div>
      <div className="mt-3 flex gap-2">
        {data.images.slice(0, 2).map((im) => (
          // eslint-disable-next-line @next/next/no-img-element -- foto publik
          <img key={im.upload_id} src={im.url} alt="" className="size-[72px] rounded-xl object-cover" />
        ))}
        <Link href={`/produk/${id}`} aria-label="Kelola foto di form lengkap" className="grid size-[72px] place-items-center rounded-xl border border-dashed border-[#c9c4d2] text-[20px] text-purple">+</Link>
      </div>
      <div className="mt-3 space-y-3">
        <div><label htmlFor={`${fid}-n`} className="mb-1 block text-[14px] font-bold">Nama produk</label>
          <input id={`${fid}-n`} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} className={cn(inputClass, "h-11")} /><E k="name" /></div>
        <div className="grid gap-2.5">
          <div><label htmlFor={`${fid}-k`} className="mb-1 block text-[14px] font-bold">Dapur mitra</label>
            <select id={`${fid}-k`} value={p.kitchen_id} onChange={(e) => setP({ ...p, kitchen_id: e.target.value })} className={sel("h-11 w-full")}>
              <option value="" disabled>{list.kitchens.length ? "Pilih dapur mitra" : "Belum ada dapur mitra"}</option>
              {list.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></div>
          <div><label htmlFor={`${fid}-c`} className="mb-1 block text-[14px] font-bold">Kategori</label>
            <select id={`${fid}-c`} value={p.category_id} onChange={(e) => setP({ ...p, category_id: Number(e.target.value) })} className={sel("h-11 w-full")}>
              <option value={0} disabled>{list.categories.length ? "Pilih kategori" : "Belum ada kategori"}</option>
              {list.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label htmlFor={`${fid}-p`} className="mb-1 block text-[14px] font-bold">Harga jual</label>
            <input id={`${fid}-p`} inputMode="numeric" value={dotted(p.price)} onChange={(e) => setP({ ...p, price: Number(digits(e.target.value)) })} className={cn(inputClass, "h-11")} /><E k="price" /></div>
          <div><label htmlFor={`${fid}-hd`} className="mb-1 block text-[14px] font-bold">Harga distributor</label>
            <input id={`${fid}-hd`} inputMode="numeric" placeholder="Rp" value={p.distributor_price ? dotted(p.distributor_price) : ""} onChange={(e) => setP({ ...p, distributor_price: Number(digits(e.target.value)) || null })} className={cn(inputClass, "h-11")} /><E k="distributor_price" /></div>
          <div><label htmlFor={`${fid}-s`} className="mb-1 block text-[14px] font-bold">Stok</label>
            <input id={`${fid}-s`} inputMode="numeric" value={p.stock} onChange={(e) => setP({ ...p, stock: Number(digits(e.target.value)) })} className={cn(inputClass, "h-11")} /><E k="stock" /></div>
          <div><label htmlFor={`${fid}-b`} className="mb-1 block text-[14px] font-bold">Berat</label>
            <input id={`${fid}-b`} value={p.net_weight} onChange={(e) => setP({ ...p, net_weight: e.target.value })} className={cn(inputClass, "h-11")} /></div>
          <div><label htmlFor={`${fid}-t`} className="mb-1 block text-[14px] font-bold">Suhu simpan</label>
            <input id={`${fid}-t`} value={p.storage_temp} onChange={(e) => setP({ ...p, storage_temp: e.target.value })} className={cn(inputClass, "h-11")} /></div>
        </div>
        <div><label htmlFor={`${fid}-d`} className="mb-1 block text-[14px] font-bold">Deskripsi &amp; cara masak</label>
          <textarea id={`${fid}-d`} rows={3} value={p.description} onChange={(e) => setP({ ...p, description: e.target.value })} className={cn(inputClass, "h-auto py-2")} /><E k="description" /></div>
        {Object.keys(errors).some((k) => !["name", "price", "distributor_price", "stock", "description"].includes(k)) ? (
          <p className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">{Object.values(errors).join(" ")} <Link href={`/produk/${id}`} className="font-bold underline">Buka form lengkap</Link></p>
        ) : null}
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto] gap-2.5">
        <Button className="h-12 rounded-xl" loading={busy} onClick={async () => {
          const r = await save<{ version: number }>(`/products/${id}`, "PUT", payload(p, data.images.map((i) => i.upload_id)), "Produk tersimpan");
          if (r) { setP({ ...p, version: r.version }); onDone(); }
        }}>Simpan</Button>
        <Button variant="outline" className="h-12 rounded-xl border-line" onClick={() => setP(data.product)}>Batal</Button>
      </div>
      <Link href={`/produk/${id}`} className="mt-3 inline-block text-[14px] font-bold text-purple hover:underline">Buka form lengkap (foto, sertifikat, status)</Link>
    </section>
  );
}

/** Admin-Produk.jpg */
export function Products() {
  const qc = useQueryClient();
  const toast = useToast();
  const sid = useId();
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [kitchen, setKitchen] = useState("");
  const [pick, setPick] = useState("");
  useEffect(() => { const t = setTimeout(() => setQd(q), 300); return () => clearTimeout(t); }, [q]);
  const { data, isLoading } = useQuery({ queryKey: ["products", qd, kitchen], queryFn: () => api<ProductList>(`/products?${new URLSearchParams({ q: qd, kitchen })}`), placeholderData: keepPreviousData });
  const items = data?.items ?? [];
  const current = pick || items[0]?.id || "";
  const refresh = () => void qc.invalidateQueries({ queryKey: ["products"] });
  const toggle = async (id: string, visible: boolean) => {
    try {
      await api(`/products/${id}/visible`, { method: "PATCH", body: { visible } });
      toast({ title: visible ? "Produk ditayangkan" : "Produk disembunyikan dari toko" });
      refresh();
      void qc.invalidateQueries({ queryKey: ["product", id] });
    } catch (e) {
      toast({ tone: "error", title: "Belum bisa ditayangkan", description: e instanceof ApiError ? e.message : "Coba lagi.", action: { label: "Buka form", onClick: () => { window.location.href = withBase(`/produk/${id}`); } } });
    }
  };
  return (
    <>
      <MobileTop back="/lainnya" title="Produk" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading mr-auto hidden text-[36px] leading-none lg:block">Produk</h1>
          <label htmlFor={sid} className="sr-only">Cari produk</label>
          <input id={sid} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama produk" className={cn(inputClass, "h-12 sm:w-[260px]")} />
          <label htmlFor={`${sid}-k`} className="sr-only">Dapur</label>
          <select id={`${sid}-k`} value={kitchen} onChange={(e) => { setKitchen(e.target.value); setPick(""); }} className={sel("w-full sm:w-[220px]")}>
            <option value="">Semua dapur</option>{data?.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
        </div>
        <SubmissionsNotice />
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_380px]">
          <div>
            <div className="overflow-hidden rounded-[18px] border border-line bg-white">
              {isLoading ? <div className="p-5"><SkeletonList rows={5} /></div> : items.length === 0 ? (
                <Empty title={qd ? `Tidak ada produk “${qd}”` : "Belum ada produk"} description={kitchen ? "Dapur ini belum punya produk. Tambahkan produk pertama dari data yang dikirim PIC. Produk tersimpan sebagai draf dulu." : undefined}
                  action={<Link href="/produk/baru" className="inline-flex h-11 items-center rounded-[11px] bg-purple px-4 font-bold text-white">+ Tambah produk</Link>} />
              ) : (
                <table className="w-full text-left text-[15px]">
                  <thead className="border-b border-line text-[13px] text-muted"><tr><th className="px-5 py-3 font-semibold">Produk</th><th className="hidden py-3 pr-4 font-semibold xl:table-cell">Dapur</th><th className="hidden py-3 pr-4 font-semibold sm:table-cell">Harga</th><th className="hidden py-3 pr-4 font-semibold sm:table-cell">Stok</th><th className="px-5 py-3 text-right font-semibold sm:text-left">Tampil</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {items.map((p) => (
                      <tr key={p.id} className={cn("cursor-pointer hover:bg-bg", current === p.id && "bg-[#faf8ff]")} onClick={() => setPick(p.id)}>
                        <td className="px-5 py-3">
                          <button type="button" className="flex min-w-0 items-center gap-3 text-left" onClick={() => setPick(p.id)}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- foto publik */}
                            {p.image ? <img src={p.image} alt="" className="size-11 shrink-0 rounded-lg object-cover" /> : <span className="size-11 shrink-0 rounded-lg bg-line" />}
                            <span><b className="block">{p.name}</b><span className="text-[13px] text-muted">{p.category_name}{p.net_weight ? ` · ${p.net_weight}` : ""}{p.status === "draf" ? " · draf" : ""}</span>
                              <span className="mt-0.5 block text-[14px] sm:hidden"><b>{rupiah(p.price)}</b> · <span className={cn(p.stock === 0 && "font-bold text-warn")}>{p.stock === 0 ? "stok habis" : `stok ${p.stock}`}</span></span></span>
                          </button>
                        </td>
                        <td className="hidden py-3 pr-4 text-[14px] text-muted xl:table-cell">{p.kitchen_name}</td>
                        <td className="hidden whitespace-nowrap py-3 pr-4 sm:table-cell">{rupiah(p.price)}</td>
                        <td className={cn("hidden whitespace-nowrap py-3 pr-4 sm:table-cell", p.stock === 0 && "font-bold text-warn")}>{p.stock === 0 ? "0 · habis" : p.stock}</td>
                        <td className="px-5 py-3 text-right sm:text-left" onClick={(e) => e.stopPropagation()}><Toggle on={p.status === "tayang"} label={`Tampilkan ${p.name}`} onChange={(v) => toggle(p.id, v)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <Link href="/produk/baru" className="mt-5 inline-flex h-12 items-center rounded-[11px] border border-ink/80 bg-white px-5 font-bold hover:bg-bg">+ Tambah produk</Link>
          </div>
          {current && data ? <QuickEdit key={current} id={current} list={data} onDone={refresh} /> : null}
        </div>
      </div>
    </>
  );
}

/** Admin-ProdukForm--normal / --error (tambah & edit lengkap). */
export function ProductForm({ id }: { id?: string }) {
  const router = useRouter();
  const fid = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const { data: list } = useQuery({ queryKey: ["products", "", ""], queryFn: () => api<ProductList>("/products") });
  const { data: detail } = useQuery({ queryKey: ["product", id], queryFn: () => api<ProductDetail>(`/products/${id}`), enabled: !!id });
  const empty: Product = { id: "", kitchen_id: "", category_id: 0, name: "", slug: "", description: "", ingredients: "", cooking_guide: "", storage_guide: "", price: 0, distributor_price: null, stock: 0,
    max_per_order: 10, net_weight: "", contents: "", ship_weight_grams: 0, storage_temp: "−18 °C", shelf_life: "3 bulan", box_size: "kecil", halal_certified: false,
    pirt_no: null, halal_no: null, status: "draf", version: 0, updated_at: "", min_order: 1, preorder_enabled: false, preorder_days: 3, preorder_weekly_quota: null, preorder_max_per_order: 10 };
  const [p, setP] = useState<Product>(empty);
  const [imgs, setImgs] = useState<{ upload_id: string; url: string }[]>([]);
  const [weightS, setWeightS] = useState("");
  const [uploading, setUploading] = useState(false);
  const [upErr, setUpErr] = useState<{ name: string; reason: string } | null>(null);
  const { save, errors, busy } = useSave();
  useEffect(() => {
    if (detail) { setP(detail.product); setImgs(detail.images); setWeightS(detail.product.ship_weight_grams ? String(detail.product.ship_weight_grams / 1000).replace(".", ",") + " kg" : ""); }
  }, [detail]);
  useEffect(() => { if (!id && list && !p.kitchen_id) setP((x) => ({ ...x, kitchen_id: String(list.kitchens[0]?.id ?? ""), category_id: Number(list.categories[0]?.id ?? 0) })); }, [list, id, p.kitchen_id]);
  const set = <K extends keyof Product>(k: K, v: Product[K]) => setP((x) => ({ ...x, [k]: v }));
  const kitchenName = list?.kitchens.find((k) => String(k.id) === p.kitchen_id)?.name ?? "";
  const grams = Math.round(Number(weightS.replace(/[^\d,.]/g, "").replace(",", ".")) * (/\bg\b|gr/.test(weightS) && !/kg/.test(weightS) ? 1 : 1000)) || 0;

  const pick = async (files: FileList | null) => {
    if (!files) return;
    setUpErr(null);
    setUploading(true);
    for (const f of Array.from(files).slice(0, 5 - imgs.length)) {
      try { const u = await uploadAdmin(f, "product_image"); setImgs((x) => [...x, { upload_id: u.upload_id, url: u.previewUrl }]); }
      catch (e) { setUpErr({ name: f.name, reason: e instanceof ApiError ? e.message : "Unggahan gagal." }); break; }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  };
  const submit = async (status: Product["status"]) => {
    const body = { ...payload({ ...p, status, ship_weight_grams: grams }, imgs.map((i) => i.upload_id)) };
    const r = await save<{ id: string; version: number }>(id ? `/products/${id}` : "/products", id ? "PUT" : "POST", body, status === "tayang" ? "Produk ditayangkan" : "Produk tersimpan sebagai draf");
    if (r) {
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["product", r.id] });
      router.push(`/produk/${r.id}`);
      setP((x) => ({ ...x, status, version: r.version }));
    }
  };
  const errCount = Object.keys(errors).length;
  const lbl = { name: "nama", price: "harga", distributor_price: "harga distributor", pirt_no: "nomor PIRT", images: "foto", description: "deskripsi", ship_weight_grams: "berat kirim", stock: "stok", max_per_order: "maks. per pesanan" } as Record<string, string>;
  const E = ({ k }: { k: string }) => (errors[k] ? <p id={`${fid}-${k}-e`} className="mt-1.5 text-[13px] text-danger">{errors[k]}</p> : null);
  const inv = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${fid}-${k}-e` : undefined });
  const L = ({ h, children }: { h: string; children: React.ReactNode }) => <label htmlFor={h} className="mb-1.5 block text-[15px] font-bold">{children}</label>;
  const card = "rounded-[18px] border border-line bg-white p-5";

  return (
    <>
      <MobileTop back="/produk" title={id ? "Edit produk" : "Tambah produk"} />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <nav aria-label="Lokasi" className="hidden text-[14px] text-muted lg:block"><Link href="/produk" className="font-bold text-purple">Produk</Link> / {id ? p.name || "Edit" : "Tambah produk"}</nav>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-heading mr-auto hidden text-[34px] leading-none lg:block">{id ? "Edit produk" : "Tambah produk"}</h1>
          <Link href="/produk" className="inline-flex h-11 items-center rounded-[11px] border border-line bg-white px-4 font-bold hover:bg-bg">Batal</Link>
          <Button className="h-11" loading={busy} onClick={() => submit("tayang")}>Simpan &amp; tayangkan</Button>
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_300px]">
          <div className="min-w-0 space-y-4">
            {errCount ? <p role="alert" className="rounded-xl border border-[#f2b8b2] bg-danger-soft px-4 py-3 text-[15px] text-danger"><b>{errCount} kolom perlu diperbaiki</b> sebelum produk bisa disimpan: {Object.keys(errors).map((k) => lbl[k] ?? k).join(", ")}.</p> : null}
            <section className={card} aria-labelledby={`${fid}-foto`}>
              <h2 id={`${fid}-foto`} className="text-[17px] font-bold">Foto produk</h2>
              <p className="text-[13px] text-muted">Minimal 1 foto, rasio 1:1, maks. 5 MB. Foto pertama jadi foto utama; pakai tombol ← → untuk mengubah urutan.</p>
              <input ref={fileRef} type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files)} />
              <ul className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5">
                {imgs.map((im, i) => (
                  <li key={im.upload_id} className={cn("relative aspect-square overflow-hidden rounded-xl", i === 0 && "ring-2 ring-purple")}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- publik/blob */}
                    <img src={im.url} alt={`Foto ${i + 1}`} className="size-full object-cover" />
                    {i === 0 ? <span className="absolute left-1.5 top-1.5 rounded-md bg-purple px-1.5 py-0.5 text-[11px] font-bold text-white">Utama</span> : null}
                    <button type="button" aria-label={`Hapus foto ${i + 1}`} onClick={() => setImgs(imgs.filter((_, j) => j !== i))} className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-ink/70 text-white"><X size={13} /></button>
                    <span className="absolute inset-x-1.5 bottom-1.5 flex justify-between">
                      {i > 0 ? <button type="button" aria-label="Geser ke kiri" onClick={() => { const n = [...imgs]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; setImgs(n); }} className="grid size-6 place-items-center rounded-full bg-white/90 text-[12px] font-bold">←</button> : <span />}
                      {i < imgs.length - 1 ? <button type="button" aria-label="Geser ke kanan" onClick={() => { const n = [...imgs]; [n[i + 1], n[i]] = [n[i]!, n[i + 1]!]; setImgs(n); }} className="grid size-6 place-items-center rounded-full bg-white/90 text-[12px] font-bold">→</button> : null}
                    </span>
                  </li>
                ))}
                {imgs.length < 5 ? (
                  <li><button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className={cn("grid aspect-square w-full place-items-center rounded-xl border border-dashed bg-[#fffdf6] text-[13px] text-muted", errors.images ? "border-danger" : "border-[#d9cf9f]")}>
                    <span><b className="block text-[18px] text-purple">+</b>{uploading ? "Mengunggah…" : "Tambah foto"}</span></button></li>
                ) : null}
              </ul>
              <E k="images" />
              {upErr ? <div className="mt-3"><UploadError fileName={upErr.name} reason={upErr.reason} hint="Gunakan JPG/PNG. Kamera HP: pilih “Paling kompatibel”." onPickAgain={() => fileRef.current?.click()} /></div> : null}
            </section>
            <section className={cn(card, "space-y-4")}>
              <h2 className="text-[17px] font-bold">Info dasar</h2>
              <div><L h={`${fid}-n`}>Nama produk</L><input id={`${fid}-n`} value={p.name} maxLength={60} onChange={(e) => set("name", e.target.value)} className={cn(inputClass, "h-12")} {...inv("name")} />
                {errors.name ? <E k="name" /> : <p className="mt-1.5 text-[13px] text-muted">Tulis jenis, varian, dan isi. Maks. 60 karakter.</p>}</div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div><L h={`${fid}-k`}>Dapur mitra</L>
                  <select id={`${fid}-k`} value={p.kitchen_id} onChange={(e) => set("kitchen_id", e.target.value)} className={sel("w-full")} {...inv("kitchen_id")}>
                    <option value="" disabled>{list && !list.kitchens.length ? "Belum ada dapur mitra" : "Pilih dapur mitra"}</option>
                    {list?.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
                  {errors.kitchen_id ? <E k="kitchen_id" /> : list && !list.kitchens.length
                    ? <p className="mt-1.5 text-[13px] text-warn">Tambahkan dapur dulu di <Link href="/dapur" className="font-bold underline">Dapur mitra</Link>.</p> : null}</div>
                <div><L h={`${fid}-c`}>Kategori</L>
                  <select id={`${fid}-c`} value={p.category_id} onChange={(e) => set("category_id", Number(e.target.value))} className={sel("w-full")} {...inv("category_id")}>
                    <option value={0} disabled>{list && !list.categories.length ? "Belum ada kategori" : "Pilih kategori"}</option>
                    {list?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  {errors.category_id ? <E k="category_id" /> : list && !list.categories.length
                    ? <p className="mt-1.5 text-[13px] text-warn">Tambahkan kategori dulu di <Link href="/kategori" className="font-bold underline">Kategori</Link>.</p> : null}</div>
              </div>
              <div><L h={`${fid}-d`}>Deskripsi</L><textarea id={`${fid}-d`} rows={3} value={p.description} onChange={(e) => set("description", e.target.value)} className={cn(inputClass, "h-auto py-2.5")} {...inv("description")} /><E k="description" /></div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div><L h={`${fid}-i`}>Komposisi</L><textarea id={`${fid}-i`} rows={2} value={p.ingredients} onChange={(e) => set("ingredients", e.target.value)} className={cn(inputClass, "h-auto py-2.5")} /></div>
                <div><L h={`${fid}-g`}>Cara masak</L><textarea id={`${fid}-g`} rows={2} value={p.cooking_guide} onChange={(e) => set("cooking_guide", e.target.value)} className={cn(inputClass, "h-auto py-2.5")} /></div>
              </div>
            </section>
            <section className={card}>
              <h2 className="text-[17px] font-bold">Harga &amp; stok</h2>
              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div><L h={`${fid}-p`}>Harga jual</L><input id={`${fid}-p`} inputMode="numeric" placeholder="Rp" value={p.price ? dotted(p.price) : ""} onChange={(e) => set("price", Number(digits(e.target.value)))} className={cn(inputClass, "h-12")} {...inv("price")} />
                  {errors.price ? <E k="price" /> : <p className="mt-1.5 text-[13px] text-muted">Harga yang dibayar pembeli di Frosmart.</p>}</div>
                <div><L h={`${fid}-hd`}>Harga distributor</L><input id={`${fid}-hd`} inputMode="numeric" placeholder="Rp" value={p.distributor_price ? dotted(p.distributor_price) : ""} onChange={(e) => set("distributor_price", Number(digits(e.target.value)) || null)} className={cn(inputClass, "h-12")} {...inv("distributor_price")} />
                  {errors.distributor_price ? <E k="distributor_price" /> : p.distributor_price && p.price ? (
                    <p className={cn("mt-1.5 text-[13px]", p.distributor_price > p.price ? "text-danger" : "text-muted")}>Margin Frosmart {rupiah(p.price - p.distributor_price)} ({Math.round(((p.price - p.distributor_price) / p.price) * 1000) / 10}%). Tidak tampil ke pembeli.</p>
                  ) : <p className="mt-1.5 text-[13px] text-muted">Harga beli dari dapur sesuai kerja sama. Dipakai menghitung pencairan dapur. Tidak tampil ke pembeli.</p>}</div>
                <div><L h={`${fid}-s`}>Stok tersedia</L><input id={`${fid}-s`} inputMode="numeric" value={p.stock} onChange={(e) => set("stock", Number(digits(e.target.value)))} className={cn(inputClass, "h-12")} {...inv("stock")} />
                  <p className="mt-1.5 text-[13px] text-muted">Diperbarui dapur lewat WA, diinput admin.</p></div>
                <div><L h={`${fid}-m`}>Maks. per pesanan</L><input id={`${fid}-m`} inputMode="numeric" value={p.max_per_order} onChange={(e) => set("max_per_order", Number(digits(e.target.value)))} className={cn(inputClass, "h-12")} {...inv("max_per_order")} /><E k="max_per_order" /></div>
                <div><L h={`${fid}-mo`}>Minimal pesan</L><input id={`${fid}-mo`} inputMode="numeric" value={p.min_order ?? 1} onChange={(e) => set("min_order", Number(digits(e.target.value)) || 1)} className={cn(inputClass, "h-12")} {...inv("min_order")} /><E k="min_order" /></div>
              </div>
              <fieldset className="mt-4 rounded-xl border border-line p-4">
                <legend className="px-1 text-[15px] font-bold">Pre-order</legend>
                <label className="flex items-center gap-2.5 text-[15px]"><input type="checkbox" checked={!!p.preorder_enabled} onChange={(e) => set("preorder_enabled", e.target.checked)} className="size-[18px] accent-purple" />
                  Terima pre-order saat stok habis</label>
                <p className="mt-1 text-[13px] text-muted">Pembeli bayar penuh di awal; dapur memasak setelah pembayaran diverifikasi. Dapur juga bisa mengatur ini dari portal penjual.</p>
                {p.preorder_enabled ? (
                  <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div><L h={`${fid}-pd`}>Lama produksi (hari)</L><input id={`${fid}-pd`} inputMode="numeric" value={p.preorder_days ?? 3} onChange={(e) => set("preorder_days", Number(digits(e.target.value)))} className={cn(inputClass, "h-12")} {...inv("preorder.days")} /><E k="preorder.days" /></div>
                    <div><L h={`${fid}-pq`}>Kuota per minggu</L><input id={`${fid}-pq`} inputMode="numeric" placeholder="Tanpa batas" value={p.preorder_weekly_quota ?? ""} onChange={(e) => set("preorder_weekly_quota", Number(digits(e.target.value)) || null)} className={cn(inputClass, "h-12")} {...inv("preorder.weekly_quota")} /><E k="preorder.weekly_quota" /></div>
                    <div><L h={`${fid}-pm`}>Maks. per pesanan</L><input id={`${fid}-pm`} inputMode="numeric" value={p.preorder_max_per_order ?? p.max_per_order} onChange={(e) => set("preorder_max_per_order", Number(digits(e.target.value)))} className={cn(inputClass, "h-12")} {...inv("preorder.max_per_order")} /><E k="preorder.max_per_order" /></div>
                  </div>
                ) : null}
              </fieldset>
            </section>
            <section className={card}>
              <h2 className="text-[17px] font-bold">Berat, simpan &amp; pengiriman</h2>
              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
                <div><L h={`${fid}-w`}>Berat bersih</L><input id={`${fid}-w`} value={p.net_weight} placeholder="500 gr" onChange={(e) => set("net_weight", e.target.value)} className={cn(inputClass, "h-12")} /></div>
                <div><L h={`${fid}-o`}>Isi</L><input id={`${fid}-o`} value={p.contents} placeholder="20 pcs" onChange={(e) => set("contents", e.target.value)} className={cn(inputClass, "h-12")} /></div>
                <div><L h={`${fid}-sw`}>Berat kirim (dengan kemasan)</L><input id={`${fid}-sw`} value={weightS} placeholder="0,6 kg" onChange={(e) => setWeightS(e.target.value)} className={cn(inputClass, "h-12")} {...inv("ship_weight_grams")} />
                  {errors.ship_weight_grams ? <E k="ship_weight_grams" /> : <p className="mt-1.5 text-[13px] text-muted">Dipakai untuk hitung ongkir.</p>}</div>
                <div><L h={`${fid}-st`}>Suhu simpan</L><select id={`${fid}-st`} value={p.storage_temp} onChange={(e) => set("storage_temp", e.target.value)} className={sel("w-full")}>{["−18 °C", "−20 °C", "−22 °C"].map((t) => <option key={t}>{t}</option>)}</select></div>
                <div><L h={`${fid}-sl`}>Masa simpan di freezer</L><input id={`${fid}-sl`} value={p.shelf_life} onChange={(e) => set("shelf_life", e.target.value)} className={cn(inputClass, "h-12")} /></div>
                <div><L h={`${fid}-bx`}>Ukuran box</L><select id={`${fid}-bx`} value={p.box_size} onChange={(e) => set("box_size", e.target.value)} className={sel("w-full")}><option value="kecil">Kecil (≤ 3 kg)</option><option value="sedang">Sedang (≤ 6 kg)</option><option value="besar">Besar (≤ 10 kg)</option></select></div>
              </div>
            </section>
            <section className={card}>
              <h2 className="text-[17px] font-bold">Sertifikat</h2>
              <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div><L h={`${fid}-pi`}>Nomor PIRT</L><input id={`${fid}-pi`} value={p.pirt_no ?? ""} placeholder="Contoh: 2.06.3276.01.0123-29" onChange={(e) => set("pirt_no", e.target.value)} className={cn(inputClass, "h-12")} {...inv("pirt_no")} /><E k="pirt_no" /></div>
                <div><L h={`${fid}-h`}>Nomor sertifikat halal</L><input id={`${fid}-h`} value={p.halal_no ?? ""} placeholder="Kosongkan jika belum ada" onChange={(e) => set("halal_no", e.target.value)} className={cn(inputClass, "h-12")} />
                  <p className="mt-1.5 text-[13px] text-muted">Label Halal hanya tampil kalau nomor diisi.</p></div>
              </div>
            </section>
          </div>
          <aside className="space-y-4">
            <section className={card}>
              <p className="label-mono text-muted">Pratinjau di toko</p>
              <div className="mt-3 overflow-hidden rounded-2xl border border-line">
                <div className="relative aspect-square bg-line">
                  {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau */}
                  {imgs[0] ? <img src={imgs[0].url} alt="" className="size-full object-cover" /> : null}
                  {p.halal_no ? <span className="absolute left-2.5 top-2.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-bold text-success">Halal</span> : null}
                </div>
                <div className="p-3">
                  <p className="text-[13px] text-muted">{kitchenName}</p>
                  <p className="font-bold">{p.name || "Nama produk"}</p>
                  <p className="text-[13px] text-muted">{[p.net_weight, p.contents, p.storage_temp].filter(Boolean).join(" · ")}</p>
                  <p className="text-[20px] font-extrabold">{p.price ? rupiah(p.price) : <PlaceholderChip>[HARGA]</PlaceholderChip>}</p>
                </div>
              </div>
            </section>
            <section className={card}>
              <h2 className="text-[17px] font-bold">Status</h2>
              <fieldset className="mt-2 space-y-2.5">
                <legend className="sr-only">Status produk</legend>
                {([["draf", "Draf", "Belum tampil ke pembeli"], ["tayang", "Tayang", "Tampil dan bisa dibeli"], ["arsip", "Arsip", "Disembunyikan, riwayat tetap"]] as const).map(([k, l, d]) => (
                  <label key={k} className="flex cursor-pointer gap-2.5"><input type="radio" name={`${fid}-st`} checked={p.status === k} onChange={() => set("status", k)} className="mt-1 accent-purple" />
                    <span><b className="block">{l}</b><span className="text-[13px] text-muted">{d}</span></span></label>
                ))}
              </fieldset>
              <Button block className="mt-4 h-12 rounded-xl" loading={busy} onClick={() => submit(p.status === "arsip" ? "arsip" : "tayang")}>{p.status === "arsip" ? "Simpan arsip" : "Simpan & tayangkan"}</Button>
              <Button block variant="outline" className="mt-2.5 h-12 rounded-xl border-line" loading={busy} onClick={() => submit("draf")}>Simpan sebagai draf</Button>
            </section>
            {p.updated_at ? <p className="text-[13px] text-muted">Terakhir disimpan {new Date(p.updated_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} WIB.</p> : null}
          </aside>
        </div>
      </div>
    </>
  );
}
