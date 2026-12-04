"use client";

import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ImagePlus } from "lucide-react";
import { Button, ConfirmDialog, Dialog, Empty, SkeletonList, UploadError, cn, inputClass, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { uploadAdmin } from "@/lib/upload";
import { useSave } from "@/lib/useSave";
import { MobileTop } from "./Shell";

export interface CategoryRow {
  id: number;
  name: string;
  slug: string;
  sort_order: number;
  image_upload_id: string | null;
  image_url: string;
  product_count: number;
  live_count: number;
}

const ACCEPT = "image/jpeg,image/png,image/webp,image/heic";

/** Pilih + unggah satu gambar katalog. Dipakai kategori dan sampul dapur. */
export function ImagePicker({ url, onUploaded, onRemove, label, aspect = "aspect-[4/3]", error }: {
  url: string; onUploaded: (u: { upload_id: string; url: string }) => void; onRemove?: () => void; label: string; aspect?: string; error?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [upErr, setUpErr] = useState<{ name: string; reason: string } | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setUpErr(null);
    setBusy(true);
    try {
      const u = await uploadAdmin(f, "product_image");
      onUploaded({ upload_id: u.upload_id, url: u.previewUrl });
    } catch (e) {
      setUpErr({ name: f.name, reason: e instanceof ApiError ? e.message : "Unggahan gagal. Coba lagi." });
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  };
  return (
    <div>
      <p className="mb-1.5 text-[14px] font-bold" id={`${id}-l`}>{label}</p>
      <input ref={ref} id={id} type="file" accept={ACCEPT} className="sr-only" aria-labelledby={`${id}-l`} onChange={(e) => void pick(e.target.files?.[0])} />
      <div className={cn("relative overflow-hidden rounded-[14px] border bg-[#fffdf6]", aspect, error ? "border-danger" : "border-dashed border-[#d9cf9f]")}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- foto publik / pratinjau lokal
          <img src={url} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="absolute inset-0 grid place-items-center text-center text-[13px] text-muted">
            <span><ImagePlus className="mx-auto mb-1 size-6 text-purple" aria-hidden />{busy ? "Mengunggah…" : "Pilih gambar"}</span>
          </button>
        )}
        {url && busy ? <span className="absolute inset-0 grid place-items-center bg-white/70 text-[13px] font-bold">Mengunggah…</span> : null}
      </div>
      {url ? (
        <div className="mt-2 flex gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => ref.current?.click()}>Ganti gambar</Button>
          {onRemove ? <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onRemove}>Hapus gambar</Button> : null}
        </div>
      ) : null}
      <p className="mt-1.5 text-[12.5px] text-muted">JPG, PNG, atau WEBP, maks. 5 MB. Foto landscape (mendatar), objek di tengah.</p>
      {error ? <p className="mt-1 text-sm text-danger">{error}</p> : null}
      {upErr ? <div className="mt-2"><UploadError fileName={upErr.name} reason={upErr.reason} hint="Gunakan JPG/PNG. Kamera HP: pilih “Paling kompatibel”." onPickAgain={() => ref.current?.click()} /></div> : null}
    </div>
  );
}

function CategoryDialog({ open, onClose, initial, onSaved }: { open: boolean; onClose: () => void; initial: CategoryRow | null; onSaved: () => void }) {
  const id = useId();
  const { save, errors, busy } = useSave();
  const [name, setName] = useState(initial?.name ?? "");
  const [img, setImg] = useState<{ upload_id: string | null; url: string }>({ upload_id: initial?.image_upload_id ?? null, url: initial?.image_url ?? "" });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { name, image_upload_id: img.upload_id };
    const r = initial
      ? await save(`/categories/${initial.id}`, "PUT", body, "Kategori tersimpan")
      : await save("/categories", "POST", body, "Kategori ditambahkan");
    if (r) onSaved();
  };
  return (
    <Dialog open={open} onClose={onClose} title={initial ? `Ubah kategori ${initial.name}` : "Tambah kategori"}
      footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button type="submit" form={`${id}-f`} loading={busy}>Simpan</Button></>}>
      <form id={`${id}-f`} onSubmit={submit} noValidate className="space-y-4">
        <div>
          <label htmlFor={`${id}-n`} className="mb-1.5 block text-[14px] font-bold">Nama kategori</label>
          <input id={`${id}-n`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Contoh: Dimsum" maxLength={40}
            aria-invalid={!!errors.name} aria-describedby={`${id}-ne`} className={cn(inputClass, "h-12")} />
          {errors.name ? <p id={`${id}-ne`} className="mt-1 text-sm text-danger">{errors.name}</p> : null}
        </div>
        <ImagePicker label="Gambar kategori" url={img.url} error={errors.image}
          onUploaded={(u) => setImg(u)} onRemove={() => setImg({ upload_id: null, url: "" })} />
      </form>
    </Dialog>
  );
}

/** Halaman Kategori: daftar, tambah/ubah (nama + gambar), urutan tampil, hapus kategori kosong. */
export function Categories() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["categories"], queryFn: () => api<{ items: CategoryRow[] }>("/categories") });
  const items = data?.items ?? [];
  const [edit, setEdit] = useState<CategoryRow | null | "new">(null);
  const [del, setDel] = useState<CategoryRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["categories"] });

  const move = async (i: number, dir: -1 | 1) => {
    const ids = items.map((c) => c.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    qc.setQueryData(["categories"], { items: ids.map((id) => items.find((c) => c.id === id)!) });
    try {
      await api("/categories/order", { method: "PUT", body: { ids } });
    } catch (e) {
      toast({ tone: "error", title: "Urutan belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
    refresh();
  };
  const remove = async () => {
    if (!del) return;
    setDeleting(true);
    try {
      await api(`/categories/${del.id}`, { method: "DELETE" });
      toast({ title: `Kategori ${del.name} dihapus` });
      setDel(null);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Tidak bisa dihapus", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setDeleting(false);
    }
  };
  const noImage = items.filter((c) => !c.image_url).length;

  return (
    <>
      <MobileTop back="/lainnya" title="Kategori" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading mr-auto hidden text-[36px] leading-none lg:block">Kategori</h1>
          <Button onClick={() => setEdit("new")}>+ Tambah kategori</Button>
        </div>
        <p className="mt-3 max-w-[680px] text-[15px] text-muted">
          Kategori tampil di halaman Belanja dan Kategori web pembeli, sesuai urutan di bawah. Gambar dan nama bisa diubah kapan saja.
          {noImage > 0 ? <> <b className="text-warn">{noImage} kategori belum punya gambar.</b></> : null}
        </p>

        <div className="mt-5 max-w-[860px] overflow-hidden rounded-[18px] border border-line bg-white">
          {isLoading ? <div className="p-5"><SkeletonList rows={5} /></div>
            : isError ? <Empty title="Gagal memuat kategori" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
            : items.length === 0 ? <Empty title="Belum ada kategori" description="Tambahkan kategori pertama, misalnya Dimsum atau Bakso." action={<Button onClick={() => setEdit("new")}>+ Tambah kategori</Button>} />
            : (
              <ul className="divide-y divide-line">
                {items.map((c, i) => (
                  <li key={c.id} className="flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5">
                    <div className="flex flex-col gap-1">
                      <button type="button" aria-label={`Naikkan ${c.name}`} disabled={i === 0} onClick={() => void move(i, -1)}
                        className="grid size-8 place-items-center rounded-lg border border-line hover:bg-bg disabled:opacity-30"><ArrowUp className="size-4" aria-hidden /></button>
                      <button type="button" aria-label={`Turunkan ${c.name}`} disabled={i === items.length - 1} onClick={() => void move(i, 1)}
                        className="grid size-8 place-items-center rounded-lg border border-line hover:bg-bg disabled:opacity-30"><ArrowDown className="size-4" aria-hidden /></button>
                    </div>
                    <button type="button" onClick={() => setEdit(c)} className="relative aspect-[4/3] w-[92px] shrink-0 overflow-hidden rounded-xl bg-line sm:w-[120px]" aria-label={`Ubah gambar ${c.name}`}>
                      {c.image_url
                        // eslint-disable-next-line @next/next/no-img-element -- foto publik
                        ? <img src={c.image_url} alt="" className="absolute inset-0 size-full object-cover" />
                        : <span className="absolute inset-0 grid place-items-center border border-dashed border-[#d9cf9f] bg-[#fffdf6] text-[12px] font-bold text-warn"><span><ImagePlus className="mx-auto mb-0.5 size-5" aria-hidden />Belum ada gambar</span></span>}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{c.name}</p>
                      <p className="text-[13px] text-muted">{c.product_count} produk{c.product_count > 0 ? ` · ${c.live_count} tayang` : ""}</p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button size="sm" variant="outline" onClick={() => setEdit(c)}>Ubah</Button>
                      <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDel(c)}>Hapus</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </div>

      {edit ? (
        <CategoryDialog key={edit === "new" ? "new" : edit.id} open onClose={() => setEdit(null)} initial={edit === "new" ? null : edit}
          onSaved={() => { setEdit(null); refresh(); }} />
      ) : null}
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={() => void remove()} loading={deleting} tone="danger"
        title={`Hapus kategori ${del?.name ?? ""}?`} confirmLabel="Hapus kategori">
        {del && del.product_count > 0
          ? <p>Kategori ini masih dipakai <b>{del.product_count} produk</b>. Pindahkan produknya ke kategori lain dulu (Produk › Ubah › Kategori).</p>
          : <p>Kategori akan hilang dari web pembeli. Tindakan ini tidak bisa dibatalkan.</p>}
      </ConfirmDialog>
    </>
  );
}
