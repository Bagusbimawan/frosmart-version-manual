"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Star } from "lucide-react";
import { Button, Chip, Dialog, Empty, SkeletonList, cn, inputClass, rupiah, useToast, type ChipTone } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { BuyerDetail, BuyerRow, ReviewList, ReviewRow } from "@/lib/types";
import { MobileTop, initials } from "./Shell";

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dm = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}`; };
const dmy = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const selectCls = cn(inputClass.replace("w-full ", ""), "h-12 w-auto pr-9");

export function Switcher({ active }: { active: "pembeli" | "ulasan" }) {
  return (
    <div role="tablist" aria-label="Pembeli & ulasan" className="inline-flex rounded-[14px] border border-line bg-white p-1">
      {(["pembeli", "ulasan"] as const).map((k) => (
        <Link key={k} href={`/${k}`} role="tab" aria-selected={active === k}
          className={cn("h-9 rounded-[10px] px-4 text-[15px] font-semibold leading-9", active === k ? "bg-ink text-white" : "text-ink/80 hover:bg-bg")}>
          {k === "pembeli" ? "Pembeli" : "Ulasan"}
        </Link>
      ))}
    </div>
  );
}

function useParams<T extends Record<string, string>>(defaults: T) {
  const sp = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const f = Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, sp.get(k) ?? v])) as T;
  const set = (patch: Partial<T>) => {
    const n = new URLSearchParams({ ...f, ...patch } as Record<string, string>);
    for (const [k, v] of [...n]) if (!v || v === defaults[k]) n.delete(k);
    router.replace(`${path}${n.size ? `?${n}` : ""}`, { scroll: false });
  };
  return { f, set };
}

function statusOf(b: BuyerRow): [string, ChipTone] {
  if (b.status === "diblokir") return [`Diblokir${b.cancelled ? ` · ${b.cancelled}x batal` : ""}`, "neutral"];
  if (b.open_complaint) return ["Komplain terbuka", "warn"];
  return ["Aktif", "success"];
}

function orderChip(k: string): [string, ChipTone] {
  const m: Record<string, [string, ChipTone]> = {
    bayar: ["Belum bayar", "yellow"], verifikasi: ["Dicek", "purple"], ditolak: ["Bukti ditolak", "warn"], diterima: ["Diproses", "success"],
    dikemas: ["Dikemas", "purple"], dikirim: ["Dikirim", "ice"], sampai: ["Sampai", "success"], selesai: ["Selesai", "neutral"], batal: ["Batal", "warn"],
  };
  return m[k] ?? ["—", "neutral"];
}

function BuyerPanel({ id }: { id: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { data: b, isLoading } = useQuery({ queryKey: ["buyer", id], queryFn: () => api<BuyerDetail>(`/buyers/${id}`) });
  const [note, setNote] = useState<string | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  if (isLoading || !b) return <div className="rounded-[18px] border border-line bg-white p-5"><SkeletonList rows={4} /></div>;
  const n = note ?? b.admin_note;
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["buyer", id] }); void qc.invalidateQueries({ queryKey: ["buyers"] }); };
  const block = async (blocked: boolean) => {
    setBusy(true);
    try {
      await api(`/buyers/${id}/block`, { method: "POST", body: { blocked, reason } });
      setBlockOpen(false);
      toast({ title: blocked ? "Pembeli diblokir" : "Blokir dibuka", description: blocked ? "Pembeli tidak bisa masuk dan checkout sampai blokir dibuka." : undefined });
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Gagal", description: e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : "Coba lagi." });
    } finally { setBusy(false); }
  };
  return (
    <section aria-label={`Pembeli ${b.name}`} className="rounded-[18px] border border-line bg-white px-5 py-4">
      <div className="flex items-center gap-3 border-b border-line pb-3">
        <span className="grid size-11 place-items-center rounded-full bg-purple-soft font-bold text-purple">{initials(b.name)}</span>
        <div className="flex-1"><p className="text-[17px] font-bold">{b.name}</p><p className="text-[13px] text-muted">Pembeli sejak {dmy(b.since)}</p></div>
        <a href={`https://wa.me/${b.phone}`} target="_blank" rel="noopener noreferrer" className="font-bold text-purple">Chat WA</a>
      </div>
      <dl className="text-[15px]">
        {[["WhatsApp", b.phone_masked], ["Email", b.email ?? "—"], ["Alamat", `${b.address_count} alamat${b.default_city ? ` · utama ${b.default_city}` : ""}`],
          ["Ringkasan", `${b.orders} pesanan · ${b.expired + b.cancelled} batal${b.expired ? ` (${b.expired} lewat batas)` : ""} · ${b.complaints} komplain`],
          ["Rata-rata bayar", b.avg_pay_minutes ? `${b.avg_pay_minutes} mnt setelah checkout` : "—"]].map(([k, v]) => (
          <div key={k} className="grid grid-cols-[130px_1fr] border-b border-line py-2"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      {b.status === "diblokir" ? <p className="mt-3 rounded-xl bg-bg px-3.5 py-2.5 text-[14px]"><b>Diblokir:</b> {b.blocked_reason}</p> : null}
      <p className="label-mono mt-4 text-muted">Pesanan terakhir</p>
      <ul className="mt-1 divide-y divide-line">
        {b.recent_orders.length ? b.recent_orders.map((o) => {
          const [l, t] = orderChip(o.display.key);
          return (
            <li key={o.order_no} className="flex items-center gap-2 py-2">
              <Link href={`/pesanan/${o.order_no}`} className="num flex-1 text-[14px] font-semibold text-purple hover:underline">{o.order_no}</Link>
              <Chip tone={t} className="px-2 py-0.5">{l}</Chip><b className="w-[90px] text-right text-[14px]">{rupiah(o.total)}</b>
            </li>
          );
        }) : <li className="py-2 text-[14px] text-muted">Belum ada pesanan.</li>}
      </ul>
      <label htmlFor={`note-${id}`} className="mb-1.5 mt-4 block text-[15px] font-bold">Catatan internal</label>
      <textarea id={`note-${id}`} rows={2} value={n} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Hanya terlihat oleh admin" className={cn(inputClass, "h-auto py-2.5")} />
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Button variant="outline" className="border-line" disabled={n === b.admin_note} loading={busy && !blockOpen} onClick={async () => {
          setBusy(true);
          try { await api(`/buyers/${id}/note`, { method: "PUT", body: { note: n } }); toast({ title: "Catatan tersimpan" }); setNote(null); refresh(); }
          catch (e) { toast({ tone: "error", title: "Catatan belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." }); }
          finally { setBusy(false); }
        }}>Simpan catatan</Button>
        {b.status === "diblokir" ? <Button variant="outline" className="border-line" loading={busy} onClick={() => block(false)}>Buka blokir</Button>
          : <button type="button" onClick={() => setBlockOpen(true)} className="h-11 rounded-[11px] border border-danger/40 px-4 font-bold text-danger hover:bg-danger-soft">Blokir sementara</button>}
      </div>
      <Dialog open={blockOpen} onClose={() => setBlockOpen(false)} title={`Blokir ${b.name}?`}
        footer={<><Button variant="outline" onClick={() => setBlockOpen(false)}>Batal</Button><Button variant="danger" loading={busy} disabled={!reason.trim()} onClick={() => block(true)}>Ya, blokir</Button></>}>
        <p>Pembeli tidak bisa masuk dan checkout sampai blokir dibuka. Pesanan yang sudah dibayar tetap diproses.</p>
        <label htmlFor={`reason-${id}`} className="mb-1.5 mt-4 block text-[15px] font-bold">Alasan</label>
        <input id={`reason-${id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mis. 3x pesan tanpa bayar" className={cn(inputClass, "h-12")} />
      </Dialog>
    </section>
  );
}

/** Admin-Pembeli--pembeli */
export function Buyers() {
  const { f, set } = useParams({ q: "", status: "", sort: "", pilih: "" });
  const sid = useId();
  const [q, setQ] = useState(f.q);
  useEffect(() => { const t = setTimeout(() => { if (q !== f.q) set({ q }); }, 350); return () => clearTimeout(t); }); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, isLoading } = useQuery({ queryKey: ["buyers", f.q, f.status, f.sort], queryFn: () => api<{ items: BuyerRow[] }>(`/buyers?${new URLSearchParams({ q: f.q, status: f.status, sort: f.sort })}`), placeholderData: keepPreviousData });
  const items = data?.items ?? [];
  const current = f.pilih || items[0]?.id || "";
  return (
    <>
      <MobileTop back="/lainnya" title="Pembeli & ulasan" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="font-heading hidden text-[36px] leading-none lg:block">Pembeli &amp; ulasan</h1><Switcher active="pembeli" /></div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1 sm:max-w-[300px]">
            <label htmlFor={sid} className="sr-only">Cari pembeli</label>
            <Search size={18} aria-hidden className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input id={sid} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama, nomor WA, email" className={cn(inputClass, "h-12 pl-10")} />
          </div>
          <label htmlFor={`${sid}-s`} className="sr-only">Status</label>
          <select id={`${sid}-s`} value={f.status} onChange={(e) => set({ status: e.target.value, pilih: "" })} className={selectCls}>
            <option value="">Semua status</option><option value="aktif">Aktif</option><option value="komplain">Komplain terbuka</option><option value="diblokir">Diblokir</option>
          </select>
          <label htmlFor={`${sid}-o`} className="sr-only">Urutan</label>
          <select id={`${sid}-o`} value={f.sort} onChange={(e) => set({ sort: e.target.value })} className={selectCls}>
            <option value="">Pesanan terbaru</option><option value="belanja">Total belanja terbesar</option>
          </select>
          <p className="ml-auto text-[14px] text-muted">{items.length} pembeli</p>
        </div>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_400px]">
          <div className="overflow-hidden rounded-[18px] border border-line bg-white">
            {isLoading ? <div className="p-5"><SkeletonList rows={4} /></div> : items.length === 0 ? (
              <Empty title={f.q ? `Tidak ada pembeli “${f.q}”` : "Belum ada pembeli"} description={f.q ? "Cek lagi nama, nomor WA, atau email." : undefined}
                action={f.q ? <Button variant="outline" onClick={() => { setQ(""); set({ q: "" }); }}>Hapus pencarian</Button> : undefined} />
            ) : (
              <table className="w-full text-left text-[15px]">
                <thead className="border-b border-line text-[13px] text-muted"><tr>
                  <th className="px-5 py-3 font-semibold">Pembeli</th><th className="hidden py-3 font-semibold md:table-cell">Kota</th>
                  <th className="py-3 text-right font-semibold">Pesanan</th><th className="hidden py-3 text-right font-semibold md:table-cell">Total belanja</th>
                  <th className="hidden py-3 pl-6 font-semibold lg:table-cell">Terakhir</th><th className="px-5 py-3 font-semibold">Status</th>
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {items.map((b) => {
                    const [l, t] = statusOf(b);
                    return (
                      <tr key={b.id} onClick={() => set({ pilih: b.id })} className={cn("cursor-pointer hover:bg-bg", current === b.id && "bg-[#faf8ff]")}>
                        <td className="px-5 py-3"><button type="button" className="text-left" onClick={() => set({ pilih: b.id })}><b className="block">{b.name}</b><span className="text-[13px] text-muted">{b.phone_masked}</span></button></td>
                        <td className="hidden py-3 md:table-cell">{b.city || "—"}</td>
                        <td className="py-3 text-right">{b.orders}</td>
                        <td className="hidden py-3 text-right md:table-cell">{rupiah(b.spent)}</td>
                        <td className="hidden py-3 pl-6 lg:table-cell">{b.last_order_at ? dm(b.last_order_at) : "—"}</td>
                        <td className="px-5 py-3"><Chip tone={t}>{l}</Chip></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {current ? <BuyerPanel key={current} id={current} /> : null}
        </div>
      </div>
    </>
  );
}

function Stars({ n }: { n: number }) {
  return (
    <span className="flex gap-0.5" aria-label={`${n} dari 5 bintang`}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={16} aria-hidden className={i <= n ? "fill-[#f5a524] text-[#f5a524]" : "fill-line text-line"} />)}
    </span>
  );
}

function ReviewCard({ r, onChanged }: { r: ReviewRow; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState(r.admin_reply ?? "");
  const act = async (kind: "publish" | "hide" | "reply") => {
    setBusy(kind);
    try {
      await api(`/reviews/${r.id}/${kind}`, { method: "POST", body: kind === "reply" ? { text } : undefined });
      toast({ title: kind === "publish" ? "Ulasan ditayangkan" : kind === "hide" ? "Ulasan disembunyikan" : "Balasan tersimpan" });
      setReplying(false);
      onChanged();
    } catch (e) {
      toast({ tone: "error", title: "Gagal", description: e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : "Coba lagi." });
    } finally { setBusy(""); }
  };
  const first = r.user_name.split(" ");
  const shown = first.length > 1 ? `${first[0]} ${first[first.length - 1]![0]}.` : r.user_name;
  return (
    <li className="flex gap-4 rounded-[18px] border border-line bg-white p-5">
      {/* eslint-disable-next-line @next/next/no-img-element -- foto produk publik */}
      {r.product_image ? <img src={r.product_image} alt="" className="size-14 shrink-0 rounded-xl object-cover" /> : <span className="size-14 shrink-0 rounded-xl bg-line" />}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <b className="text-[17px]">{shown}</b><Stars n={r.rating} /><span className="text-[14px] text-muted">{r.product_name}</span>
          <span className="num ml-auto text-[13px] text-muted">{dm(r.created_at)}</span>
        </div>
        <p className="mt-1.5 text-[15px]">{r.body || <span className="text-muted">(tanpa teks)</span>}</p>
        {r.tags.length ? <p className="mt-1.5 flex flex-wrap gap-1.5">{r.tags.map((t) => <Chip key={t} tone="neutral" className="px-2 py-0.5">{t}</Chip>)}</p> : null}
        {r.photos.length ? (
          <div className="mt-2.5 flex gap-2">
            {r.photos.map((u, i) => (
              <a key={i} href={u} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element -- presigned */}
                <img src={u} alt={`Foto ulasan ${i + 1}`} className="size-16 rounded-lg object-cover" />
              </a>
            ))}
          </div>
        ) : null}
        {r.flag_reason ? <p className="mt-3 rounded-xl bg-warn-soft px-4 py-2.5 text-[14px] text-warn"><span className="label-mono mr-2">Perhatian</span>Terdeteksi otomatis: {r.flag_reason}. Sembunyikan atau minta pembeli mengubah ulasan.</p> : null}
        {r.admin_reply && !replying ? <p className="mt-3 rounded-xl bg-purple-soft px-4 py-2.5 text-[14px]"><b className="text-purple">Balasan Frosmart:</b> {r.admin_reply}</p> : null}
        {replying ? (
          <div className="mt-3">
            <label htmlFor={`reply-${r.id}`} className="sr-only">Balasan</label>
            <textarea id={`reply-${r.id}`} rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Terima kasih sudah belanja…" className={cn(inputClass, "h-auto py-2.5")} />
            <div className="mt-2 flex gap-2"><Button size="sm" loading={busy === "reply"} onClick={() => act("reply")}>Simpan balasan</Button><Button size="sm" variant="outline" onClick={() => setReplying(false)}>Batal</Button></div>
          </div>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2.5">
          {r.status !== "tayang" ? <Button loading={busy === "publish"} onClick={() => act("publish")}>Tayangkan</Button> : null}
          {r.status !== "disembunyikan" ? <Button variant="outline" className="border-line" loading={busy === "hide"} onClick={() => act("hide")}>Sembunyikan</Button> : null}
          {!replying ? <Button variant="outline" className="border-line" onClick={() => setReplying(true)}>{r.admin_reply ? "Ubah balasan" : "Balas sebagai Frosmart"}</Button> : null}
        </div>
      </div>
    </li>
  );
}

/** Admin-Pembeli--ulasan */
export function Reviews() {
  const qc = useQueryClient();
  const { f, set } = useParams({ status: "tinjau", rating: "", kitchen: "" });
  const sid = useId();
  const { data, isLoading } = useQuery({ queryKey: ["reviews", f.status, f.rating, f.kitchen], queryFn: () => api<ReviewList>(`/reviews?${new URLSearchParams(f)}`), placeholderData: keepPreviousData });
  const tabs: [string, string, number | undefined][] = [["tinjau", "Perlu ditinjau", data?.counts.tinjau], ["tayang", "Tayang", data?.counts.tayang], ["disembunyikan", "Disembunyikan", data?.counts.disembunyikan]];
  return (
    <>
      <MobileTop back="/lainnya" title="Pembeli & ulasan" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="font-heading hidden text-[36px] leading-none lg:block">Pembeli &amp; ulasan</h1><Switcher active="ulasan" /></div>
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {tabs.map(([k, l, n]) => (
            <button key={k} type="button" onClick={() => set({ status: k })} aria-current={f.status === k ? "page" : undefined}
              className={cn("h-10 rounded-full border px-4 text-[15px] font-bold", f.status === k ? "border-ink bg-ink text-white" : "border-line bg-white")}>{l}{n != null ? ` · ${n}` : ""}</button>
          ))}
          <label htmlFor={`${sid}-r`} className="sr-only">Bintang</label>
          <select id={`${sid}-r`} value={f.rating} onChange={(e) => set({ rating: e.target.value })} className={cn(selectCls, "h-10")}>
            <option value="">Semua bintang</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} bintang</option>)}
          </select>
          <label htmlFor={`${sid}-k`} className="sr-only">Dapur</label>
          <select id={`${sid}-k`} value={f.kitchen} onChange={(e) => set({ kitchen: e.target.value })} className={cn(selectCls, "h-10")}>
            <option value="">Semua dapur</option>{data?.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
        </div>
        <p className="mt-4 rounded-xl bg-ice px-4 py-3 text-[14px] text-ice-ink"><span className="label-mono mr-2">Info</span>Ulasan baru tayang setelah ditinjau. Sembunyikan hanya bila berisi data pribadi, kata kasar, promosi, atau bukan tentang produk — ulasan negatif yang jujur tetap ditayangkan.</p>
        {isLoading ? <div className="mt-4"><SkeletonList rows={3} /></div> : !data?.items.length ? (
          <Empty className="mt-4 rounded-2xl border border-line bg-white" title={f.status === "tinjau" ? "Semua ulasan sudah ditinjau" : "Belum ada ulasan di sini"} description="Ulasan baru dari pembeli muncul di sini otomatis." />
        ) : (
          <ul className="mt-4 space-y-4">
            {data.items.map((r) => <ReviewCard key={r.id} r={r} onChanged={() => { void qc.invalidateQueries({ queryKey: ["reviews"] }); void qc.invalidateQueries({ queryKey: ["badges"] }); }} />)}
          </ul>
        )}
      </div>
    </>
  );
}
