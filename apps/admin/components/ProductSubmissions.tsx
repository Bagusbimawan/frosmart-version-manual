"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ConfirmDialog, Empty, SkeletonList, Tabs, WaButton, cn, inputClass, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import { MobileTop } from "./Shell";
import { logWa } from "./wa";

interface SubItem {
  id: string; kitchen_name: string; submitted_by: string; is_new: boolean; name: string; current_name: string; price: number; image: string;
  status: "menunggu" | "disetujui" | "ditolak"; request_status: string; reject_reason: string | null; created_at: string; reviewed_at: string | null;
}
type Payload = Record<string, unknown> & { name: string; price: number; status: string; category_id: number; image_upload_ids: string[] };
interface SubDetail {
  id: string; status: SubItem["status"]; reject_reason: string | null; created_at: string; kitchen_name: string; kitchen_phone: string; submitted_by: string; submitted_by_phone: string;
  payload: Payload; images: { upload_id: string; url: string }[]; current: Record<string, unknown> | null; current_images: { upload_id: string; url: string }[];
  changed_since: boolean; categories: { id: number; name: string }[];
}

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${timeWIB(iso)}`; };

/** Daftar pengajuan produk dari portal penjual. */
export function ProductSubmissions() {
  const [tab, setTab] = useState("");
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["submissions", tab], queryFn: () => api<{ items: SubItem[] }>(`/product-submissions${tab ? `?status=${tab}` : ""}`) });
  const items = data?.items ?? [];
  return (
    <>
      <MobileTop back="/produk" title="Persetujuan produk" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <h1 className="font-heading hidden text-[36px] leading-none lg:block">Persetujuan produk</h1>
        <p className="mt-2 max-w-[720px] text-[15px] text-muted">Produk baru dan perubahan (harga, foto, deskripsi) yang diajukan dapur dari portal penjual. Toko baru berubah setelah kamu setujui. Stok diubah dapur langsung tanpa persetujuan.</p>
        <Tabs className="mt-4" label="Status pengajuan" value={tab} onChange={setTab} items={[{ value: "", label: "Menunggu" }, { value: "riwayat", label: "Riwayat 60 hari" }]} />
        <div className="mt-4 max-w-[900px] overflow-hidden rounded-[18px] border border-line bg-white">
          {isLoading ? <div className="p-5"><SkeletonList rows={4} /></div>
            : isError ? <Empty title="Gagal memuat" action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
            : items.length === 0 ? <Empty title={tab ? "Belum ada riwayat" : "Tidak ada pengajuan menunggu"} description="Pengajuan dari dapur muncul di sini." />
            : (
              <ul className="divide-y divide-line">
                {items.map((s) => (
                  <li key={s.id}>
                    <Link href={`/produk/pengajuan/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-bg sm:px-5">
                      <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-line">
                        {/* eslint-disable-next-line @next/next/no-img-element -- foto publik */}
                        {s.image ? <img src={s.image} alt="" className="absolute inset-0 size-full object-cover" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2"><b className="min-w-0 truncate">{s.name}</b>
                          <Chip tone={s.is_new ? "purple" : "ice"}>{s.is_new ? "Produk baru" : "Perubahan"}</Chip>
                          {s.status !== "menunggu" ? <Chip tone={s.status === "disetujui" ? "success" : "neutral"}>{s.status === "disetujui" ? "Disetujui" : "Ditolak"}</Chip> : null}
                        </span>
                        <span className="block truncate text-[13px] text-muted">{s.kitchen_name} · {s.submitted_by} · {rupiah(s.price)} · {dmt(s.reviewed_at ?? s.created_at)}</span>
                      </span>
                      <span className="text-sm font-bold text-purple">{s.status === "menunggu" ? "Tinjau" : "Lihat"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </div>
    </>
  );
}

const FIELDS: [string, string][] = [
  ["name", "Nama"], ["category_id", "Kategori"], ["distributor_price", "Harga distributor"], ["price", "Usulan harga jual"], ["net_weight", "Berat bersih"], ["contents", "Isi"], ["max_per_order", "Maks. per pesanan"],
  ["ship_weight_grams", "Berat kirim (g)"], ["box_size", "Ukuran box"], ["storage_temp", "Suhu simpan"], ["shelf_life", "Masa simpan"],
  ["pirt_no", "No. PIRT"], ["halal_no", "No. halal"], ["description", "Deskripsi"], ["ingredients", "Komposisi"], ["cooking_guide", "Cara memasak"], ["storage_guide", "Cara simpan"],
];

/** Detail pengajuan: perbandingan lama → baru, setujui / tolak. */
export function SubmissionDetail({ id }: { id: string }) {
  const fid = useId();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ["submission", id], queryFn: () => api<SubDetail>(`/product-submissions/${id}`) });
  const [status, setStatus] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Record<string, string>>({});
  const [approving, setApproving] = useState(false);
  const [sell, setSell] = useState<number | null>(null);
  if (isLoading || !data) return <div className="p-5"><SkeletonList rows={6} /></div>;
  const p = data.payload, cur = data.current;
  const st = status ?? (p.status === "draf" ? "draf" : "tayang");
  const dist = Number(p.distributor_price) || 0;
  const price = sell ?? (Number(p.price) || 0);
  const catName = (v: unknown) => data.categories.find((c) => c.id === Number(v))?.name ?? String(v ?? "");
  const show = (k: string, v: unknown) => (v == null || v === "" ? "—" : k === "category_id" ? catName(v) : k === "price" || k === "distributor_price" ? rupiah(Number(v)) : String(v));
  const rows = FIELDS.map(([k, label]) => {
    const nv = show(k, p[k]);
    const ov = cur ? show(k, cur[k]) : null;
    return { k, label, nv, ov, changed: cur ? nv !== ov : false };
  });
  const imgChanged = cur ? data.images.map((i) => i.upload_id).join() !== data.current_images.map((i) => i.upload_id).join() : false;
  const pending = data.status === "menunggu";
  const done = () => { void qc.invalidateQueries({ queryKey: ["submissions"] }); void qc.invalidateQueries({ queryKey: ["badges"] }); router.push("/produk/pengajuan"); };

  const approve = async () => {
    setBusy(true);
    setErr({});
    try {
      await api(`/product-submissions/${id}/approve`, { method: "POST", body: { status: st, price } });
      toast({ title: "Pengajuan disetujui", description: st === "tayang" ? `${p.name} tampil di toko.` : `${p.name} disimpan sebagai draf.` });
      done();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErr(e.fields);
      toast({ tone: "error", title: "Belum bisa disetujui", description: e instanceof ApiError ? e.message : "Coba lagi." });
      setApproving(false);
    } finally {
      setBusy(false);
    }
  };
  const reject = async () => {
    setBusy(true);
    setErr({});
    try {
      await api(`/product-submissions/${id}/reject`, { method: "POST", body: { reason } });
      toast({ title: "Pengajuan ditolak", description: "Alasan tampil di portal penjual." });
      done();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErr(e.fields);
      else toast({ tone: "error", title: "Gagal", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <MobileTop back="/produk/pengajuan" title="Tinjau pengajuan" />
      <div className="max-w-[1000px] px-4 py-4 sm:px-8 sm:py-7">
        <nav aria-label="Lokasi" className="hidden text-[14px] text-muted lg:block"><Link href="/produk/pengajuan" className="font-bold text-purple">Persetujuan produk</Link> / {p.name}</nav>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="font-heading text-[28px] leading-tight sm:text-[34px]">{p.name}</h1>
          <Chip tone={cur ? "ice" : "purple"}>{cur ? "Perubahan produk" : "Produk baru"}</Chip>
          {!pending ? <Chip tone={data.status === "disetujui" ? "success" : "neutral"}>{data.status === "disetujui" ? "Disetujui" : data.status === "ditolak" ? "Ditolak" : "Dibatalkan"}</Chip> : null}
        </div>
        <p className="mt-1 text-[15px] text-muted">{data.kitchen_name} · diajukan {data.submitted_by} · {dmt(data.created_at)}</p>
        {data.changed_since ? <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">Produk ini sudah diubah admin setelah dapur mengajukan. Kolom “Saat ini” menampilkan versi terbaru — periksa sebelum menyetujui.</p> : null}
        {data.reject_reason ? <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">Alasan ditolak: {data.reject_reason}</p> : null}
        {Object.keys(err).length ? <ul className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{Object.values(err).map((m) => <li key={m}>{m}</li>)}</ul> : null}

        <section className="mt-5 rounded-[18px] border border-line bg-white p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[17px] font-bold">Foto {imgChanged ? <Chip tone="yellow">Berubah</Chip> : null}</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
            {cur ? (
              <div><p className="label-mono mb-2 text-muted">Saat ini</p>
                <div className="flex flex-wrap gap-2">{data.current_images.length ? data.current_images.map((im) => (
                  // eslint-disable-next-line @next/next/no-img-element -- foto publik
                  <img key={im.upload_id} src={im.url} alt="" className="size-20 rounded-xl object-cover" />)) : <span className="text-sm text-muted">Tanpa foto</span>}</div></div>
            ) : null}
            <div><p className="label-mono mb-2 text-muted">{cur ? "Diajukan" : "Foto"}</p>
              <div className="flex flex-wrap gap-2">{data.images.length ? data.images.map((im) => (
                <a key={im.upload_id} href={im.url} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- foto publik */}
                  <img src={im.url} alt="Foto produk diajukan" className="size-20 rounded-xl object-cover" />
                </a>)) : <span className="text-sm text-muted">Tanpa foto</span>}</div></div>
          </div>
        </section>

        <section className="mt-4 overflow-hidden rounded-[18px] border border-line bg-white">
          <table className="w-full table-fixed text-left text-[14px]">
            <thead className="border-b border-line text-[13px] text-muted">
              <tr><th className="w-[110px] px-4 py-2.5 font-semibold sm:w-[150px]">Kolom</th>{cur ? <th className="hidden px-2 py-2.5 font-semibold md:table-cell">Saat ini</th> : null}<th className="px-4 py-2.5 font-semibold">{cur ? "Diajukan" : "Isian"}</th></tr>
            </thead>
            <tbody className="divide-y divide-line align-top">
              {rows.map((r) => (
                <tr key={r.k} className={cn(r.changed && "bg-yellow-soft/60")}>
                  <th scope="row" className="px-4 py-2.5 font-semibold">{r.label}{r.changed ? <span className="sr-only"> (berubah)</span> : null}</th>
                  {cur ? <td className="hidden whitespace-pre-line px-2 py-2.5 text-muted [overflow-wrap:anywhere] md:table-cell">{r.ov}</td> : null}
                  <td className="whitespace-pre-line px-4 py-2.5 [overflow-wrap:anywhere]">
                    {r.nv}
                    {r.changed ? <span className="mt-0.5 block text-[12px] text-muted md:hidden">sebelumnya: {r.ov}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {pending ? (
          <section className="mt-4 rounded-[18px] border border-line bg-white p-4 sm:p-5">
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div><label htmlFor={`${fid}-price`} className="mb-1 block text-[15px] font-bold">Harga jual di Frosmart</label>
                <input id={`${fid}-price`} inputMode="numeric" value={price ? price.toLocaleString("id-ID") : ""} onChange={(e) => setSell(Number(e.target.value.replace(/\D/g, "")) || 0)}
                  aria-invalid={!!err.price || (!!dist && price < dist)} className={cn(inputClass, "h-11 font-mono")} />
                <p className={cn("mt-1 text-[13px]", dist && price < dist ? "text-danger" : "text-muted")}>
                  {err.price ?? (dist ? (price < dist ? "Harga jual tidak boleh di bawah harga distributor." : `Harga distributor ${rupiah(dist)} · margin ${rupiah(price - dist)} (${price ? Math.round(((price - dist) / price) * 1000) / 10 : 0}%)`) : "Harga distributor belum diisi dapur.")}</p></div>
            </div>
            <fieldset>
              <legend className="text-[15px] font-bold">Setelah disetujui</legend>
              <p className="text-[13px] text-muted">Dapur meminta: {p.status === "draf" ? "simpan dulu (tidak dijual)" : "langsung dijual"}.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {([["tayang", "Tayang di toko"], ["draf", "Simpan sebagai draf"]] as const).map(([v, l]) => (
                  <label key={v} className={cn("flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold", st === v ? "border-purple bg-purple-soft" : "border-line")}>
                    <input type="radio" name={`${fid}-st`} checked={st === v} onChange={() => setStatus(v)} className="accent-purple" />{l}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={() => setApproving(true)}>Setujui</Button>
              <Button variant="outline" onClick={() => setRejecting(true)}>Tolak</Button>
              <WaButton phone={data.submitted_by_phone} text={`Halo ${data.submitted_by}, soal pengajuan produk "${p.name}" di portal penjual Frosmart: `} editable variant="outline" recipientName={data.submitted_by}
                className="[&>svg]:hidden" onOpened={(t) => { logWa({ template_key: "pengajuan_produk", phone: data.submitted_by_phone, text: t, entity: "product_submission", entity_id: id }); toast({ title: "WA dibuka" }); }}>WA dapur</WaButton>
            </div>
          </section>
        ) : null}
      </div>

      <ConfirmDialog open={approving} onClose={() => setApproving(false)} onConfirm={() => void approve()} loading={busy}
        title={`Setujui ${cur ? "perubahan" : "produk"} ${p.name}?`} confirmLabel="Setujui">
        <p>{cur ? "Isi produk di toko diganti dengan isian yang diajukan (stok tidak berubah)." : "Produk baru dibuat untuk " + data.kitchen_name + "."} {st === "tayang" ? "Produk langsung tampil dan bisa dibeli pembeli." : "Produk disimpan sebagai draf dan belum tampil."}</p>
      </ConfirmDialog>
      <ConfirmDialog open={rejecting} onClose={() => setRejecting(false)} onConfirm={() => void reject()} loading={busy} tone="danger" title="Tolak pengajuan?" confirmLabel="Tolak pengajuan">
        <label htmlFor={`${fid}-r`} className="mb-1 block text-[14px] font-bold">Alasan (tampil ke dapur)</label>
        <textarea id={`${fid}-r`} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!err.reason} className={cn(inputClass, "h-auto py-2")}
          placeholder="Contoh: Foto kurang jelas, mohon foto ulang dengan cahaya terang." />
        {err.reason ? <p className="mt-1 text-[13px] text-danger">{err.reason}</p> : null}
      </ConfirmDialog>
    </>
  );
}
