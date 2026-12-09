"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { Button, Chip, Dialog, Empty, PlaceholderChip, SkeletonList, WaButton, cn, inputClass, useToast, type ChipTone } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import type { WaDraft } from "@/lib/types";
import { useSave } from "@/lib/useSave";
import { MobileTop } from "./Shell";
import { ImagePicker } from "./Categories";
import { KitchenMembers } from "./KitchenMembers";
import { logWa } from "./wa";
import { withBase } from "@/lib/base-path";

interface App {
  id: string; kitchen_name: string; owner_name: string; phone: string; area: string; city_name: string; address: string; categories: string[];
  capacity: string; freezer: string; pirt_status: string; halal_status: string; sells_on: string; product_count: number; message: string;
  stage: string; checklist: Record<string, boolean>; notes: string; stage_log: Record<string, { at: string; by: string }>; submitted_at: string;
}
interface KitchenRow { id: string; name: string; status: string; city: string; products: number; pic_name: string; pic_phone: string; pickup: { days_short: string; time: string; weekdays: number[] | null } }
interface KitchenList { items: KitchenRow[]; applications: App[]; cities: { id: number; name: string; in_service_area: boolean }[] }
interface KitchenDetail {
  kitchen: { id: string; name: string; pic_name: string; pic_phone: string; pickup_address: string; status: string; payout_bank: string | null; payout_account_no: string | null;
    payout_account_name: string | null; revenue_share_note: string | null; city: string; pirt_no: string | null; halal_no: string | null };
  schedules: { weekday: number; pickup_at: string }[];
  cover_url: string;
  pending_profile: { story: string | null; cover_url: string; submitted_at: string } | null;
}

/** Perubahan profil (cerita & sampul) yang diajukan dapur dari portal penjual. */
function PendingProfile({ id, p, onDone }: { id: string; p: NonNullable<KitchenDetail["pending_profile"]>; onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<"ok" | "no" | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const act = async (kind: "approve" | "reject") => {
    setBusy(kind === "approve" ? "ok" : "no");
    setErr("");
    try {
      await api(`/kitchens/${id}/profile/${kind}`, { method: "POST", body: kind === "reject" ? { reason } : {} });
      toast({ title: kind === "approve" ? "Profil dapur diperbarui di toko" : "Perubahan profil dikembalikan ke dapur" });
      setRejecting(false);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.fields.reason) setErr(e.fields.reason);
      else toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="rounded-xl border border-dashed border-yellow bg-yellow-soft/60 p-3">
      <p className="text-[14px] font-bold">Perubahan profil dari dapur <span className="font-normal text-muted">· diajukan {dmt(p.submitted_at)}</span></p>
      {p.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- foto pratinjau
        <img src={p.cover_url} alt="Foto sampul baru" className="mt-2 aspect-[3/1] w-full rounded-lg object-cover" />
      ) : null}
      {p.story ? <p className="mt-2 whitespace-pre-line text-[14px]">{p.story}</p> : null}
      {rejecting ? (
        <div className="mt-2">
          <label className="mb-1 block text-[13px] font-bold" htmlFor={`${id}-rj`}>Alasan (dikirim ke dapur)</label>
          <input id={`${id}-rj`} value={reason} onChange={(e) => setReason(e.target.value)} className={cn(inputClass, "h-10")} aria-invalid={!!err || undefined} />
          {err ? <p className="mt-1 text-[13px] text-danger">{err}</p> : null}
          <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => setRejecting(false)}>Batal</Button><Button size="sm" variant="danger" loading={busy === "no"} onClick={() => void act("reject")}>Kembalikan</Button></div>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button size="sm" loading={busy === "ok"} onClick={() => void act("approve")}>Setujui &amp; tayangkan</Button>
          <Button size="sm" variant="outline" onClick={() => setRejecting(true)}>Minta revisi</Button>
        </div>
      )}
    </div>
  );
}

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${timeWIB(iso)}`; };
const HARI = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const statusChip = (s: string): [string, ChipTone] => (s === "aktif" ? ["Aktif", "success"] : s === "uji_kirim" ? ["Uji kirim", "yellow"] : ["Nonaktif", "neutral"]);
const mask = (p: string) => { const l = "0" + p.replace(/^62/, ""); return `${l.slice(0, 4)}-xxxx-${l.slice(-4)}`; };

/** Foto sampul dapur (tampil di kartu dapur & halaman dapur web pembeli). Tersimpan langsung setelah diunggah. */
function KitchenCover({ id, url, onSaved }: { id: string; url: string; onSaved: () => void }) {
  const toast = useToast();
  const [preview, setPreview] = useState(url);
  const setCover = async (uploadID: string | null, nextUrl: string) => {
    const prev = preview;
    setPreview(nextUrl);
    try {
      await api(`/kitchens/${id}/cover`, { method: "PUT", body: { upload_id: uploadID } });
      toast({ title: uploadID ? "Foto sampul tersimpan" : "Foto sampul dihapus" });
      onSaved();
    } catch (e) {
      setPreview(prev);
      toast({ tone: "error", title: "Foto sampul belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
  };
  return <ImagePicker label="Foto sampul dapur" url={preview} onUploaded={(u) => void setCover(u.upload_id, u.url)} onRemove={() => void setCover(null, "")} />;
}

function KitchenPanel({ id, onSaved }: { id: string; onSaved: () => void }) {
  const fid = useId();
  const toast = useToast();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["kitchen", id], queryFn: () => api<KitchenDetail>(`/kitchens/${id}`) });
  const { save, errors, busy } = useSave();
  const [v, setV] = useState<null | { pic_name: string; pic_phone: string; pickup_address: string; status: string; payout: string; note: string; days: number[]; time: string; pirt: string; halal: string }>(null);
  useEffect(() => {
    if (!data) return;
    const k = data.kitchen;
    setV({ pic_name: k.pic_name, pic_phone: "0" + k.pic_phone.replace(/^62/, ""), pickup_address: k.pickup_address, status: k.status,
      payout: [k.payout_bank, k.payout_account_no, k.payout_account_name].filter(Boolean).join(" · "), note: k.revenue_share_note ?? "",
      days: data.schedules.map((s) => s.weekday), time: data.schedules[0]?.pickup_at.slice(0, 5).replace(":", ".") ?? "", pirt: k.pirt_no ?? "", halal: k.halal_no ?? "" });
  }, [data]);
  if (!data || !v) return <div className="rounded-[18px] border border-line bg-white p-5"><SkeletonList rows={4} /></div>;
  const E = ({ k }: { k: string }) => (errors[k] ? <p className="mt-1 text-[13px] text-danger">{errors[k]}</p> : null);
  const submit = async () => {
    const [bank, no, name] = v.payout.split("·").map((x) => x.trim());
    const r = await save(`/kitchens/${id}`, "PUT", { pic_name: v.pic_name, pic_phone: v.pic_phone, pickup_address: v.pickup_address, status: v.status,
      payout_bank: bank ?? "", payout_account_no: no ?? "", payout_account_name: name ?? "", revenue_share_note: v.note, pirt_no: v.pirt, halal_no: v.halal, pickup_days: v.days, pickup_time: v.time }, "Data dapur tersimpan");
    if (r) onSaved();
  };
  return (
    <section aria-label={`Dapur ${data.kitchen.name}`} className="rounded-[18px] border border-line bg-white p-5">
      <div className="flex items-center gap-3"><Image src={withBase("/brand/logo-icon.png")} alt="" width={36} height={36} className="rounded-lg" /><h2 className="text-[18px] font-bold">{data.kitchen.name}</h2></div>
      <div className="mt-4 space-y-3">
        {data.pending_profile ? <PendingProfile id={id} p={data.pending_profile} onDone={() => { void qc.invalidateQueries({ queryKey: ["kitchen", id] }); onSaved(); }} /> : null}
        <KitchenCover key={data.cover_url} id={id} url={data.cover_url} onSaved={onSaved} />
        <div><label htmlFor={`${fid}-pic`} className="mb-1 block text-[14px] font-bold">PIC &amp; WhatsApp</label>
          <div className="grid grid-cols-[1fr_1.1fr] gap-2"><input id={`${fid}-pic`} value={v.pic_name} onChange={(e) => setV({ ...v, pic_name: e.target.value })} className={cn(inputClass, "h-11")} aria-label="Nama PIC" />
            <input value={v.pic_phone} inputMode="tel" onChange={(e) => setV({ ...v, pic_phone: e.target.value })} className={cn(inputClass, "h-11")} aria-label="WhatsApp PIC" /></div>
          <E k="pic_name" /><E k="pic_phone" /></div>
        <div><label htmlFor={`${fid}-a`} className="mb-1 block text-[14px] font-bold">Alamat pickup</label>
          <textarea id={`${fid}-a`} rows={2} value={v.pickup_address} onChange={(e) => setV({ ...v, pickup_address: e.target.value })} className={cn(inputClass, "h-auto py-2")} /><E k="pickup_address" /></div>
        <fieldset><legend className="mb-1 text-[14px] font-bold">Hari jemput</legend>
          <div className="flex flex-wrap gap-1.5">{HARI.map((h, i) => {
            const on = v.days.includes(i + 1);
            return <button key={h} type="button" aria-pressed={on} onClick={() => setV({ ...v, days: on ? v.days.filter((d) => d !== i + 1) : [...v.days, i + 1].sort() })}
              className={cn("h-9 w-11 rounded-lg border text-[14px] font-bold", on ? "border-purple bg-purple-soft text-purple" : "border-line")}>{h}</button>;
          })}</div><E k="pickup_days" /></fieldset>
        <div className="grid grid-cols-2 gap-2">
          <div><label htmlFor={`${fid}-t`} className="mb-1 block text-[14px] font-bold">Jam jemput</label><input id={`${fid}-t`} value={v.time} placeholder="11.00" onChange={(e) => setV({ ...v, time: e.target.value })} className={cn(inputClass, "h-11")} /><E k="pickup_time" /></div>
          <div><label htmlFor={`${fid}-s`} className="mb-1 block text-[14px] font-bold">Status</label>
            <select id={`${fid}-s`} value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })} className={cn(inputClass, "h-11")}><option value="uji_kirim">Uji kirim</option><option value="aktif">Aktif</option><option value="nonaktif">Nonaktif</option></select></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><label htmlFor={`${fid}-pirt`} className="mb-1 block text-[14px] font-bold">No. PIRT dapur</label>
            <input id={`${fid}-pirt`} value={v.pirt} placeholder="[NO. PIRT]" onChange={(e) => setV({ ...v, pirt: e.target.value })} className={cn(inputClass, "h-11 font-mono")} /><E k="pirt_no" /></div>
          <div><label htmlFor={`${fid}-halal`} className="mb-1 block text-[14px] font-bold">No. sertifikat halal</label>
            <input id={`${fid}-halal`} value={v.halal} placeholder="[NO. HALAL]" onChange={(e) => setV({ ...v, halal: e.target.value })} className={cn(inputClass, "h-11 font-mono")} /><E k="halal_no" /></div>
        </div>
        <div><label htmlFor={`${fid}-p`} className="mb-1 block text-[14px] font-bold">Rekening pencairan dapur</label>
          <input id={`${fid}-p`} value={v.payout} placeholder="[BANK · NO. REKENING · A.N.]" onChange={(e) => setV({ ...v, payout: e.target.value })} className={cn(inputClass, "h-11")} />
          <p className="mt-1 text-[12px] text-muted">Format: bank · nomor rekening · atas nama.</p></div>
        <div><label htmlFor={`${fid}-n`} className="mb-1 block text-[14px] font-bold">Catatan kerja sama</label>
          <textarea id={`${fid}-n`} rows={2} value={v.note} placeholder="Mis. tanggal perjanjian harga distributor, minimum order, catatan lain (internal)" onChange={(e) => setV({ ...v, note: e.target.value })} className={cn(inputClass, "h-auto py-2")} />
          <p className="mt-1 text-[12px] text-muted">Kerja sama memakai harga distributor. Harga distributor diisi per produk di halaman Produk.</p></div>
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto] gap-2.5">
        <Button className="h-12 rounded-xl" loading={busy} onClick={submit}>Simpan</Button>
        <WaButton phone={data.kitchen.pic_phone} text={`Halo ${data.kitchen.pic_name}, `} editable variant="outline" recipientName={data.kitchen.pic_name} className="h-12 rounded-xl border-line [&>svg]:hidden"
          onOpened={(t) => { logWa({ template_key: "dapur_manual", phone: data.kitchen.pic_phone, text: t, entity: "kitchen", entity_id: id }); toast({ title: "WA dibuka" }); }}>WA dapur</WaButton>
      </div>
    </section>
  );
}

function NewKitchen({ open, onClose, cities, onDone }: { open: boolean; onClose: () => void; cities: KitchenList["cities"]; onDone: () => void }) {
  const fid = useId();
  const [v, setV] = useState({ name: "", pic_name: "", pic_phone: "", city_id: 0, area: "", pickup_address: "" });
  const { save, errors, busy } = useSave();
  const f = (k: keyof typeof v, label: string, extra?: object) => (
    <div><label htmlFor={`${fid}-${k}`} className="mb-1 block text-[14px] font-bold">{label}</label>
      <input id={`${fid}-${k}`} value={v[k] as string} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={cn(inputClass, "h-11")} {...extra} />
      {errors[k] ? <p className="mt-1 text-[13px] text-danger">{errors[k]}</p> : null}</div>
  );
  return (
    <Dialog open={open} onClose={onClose} title="Tambah dapur" footer={<><Button variant="outline" onClick={onClose}>Batal</Button>
      <Button loading={busy} onClick={async () => { if (await save("/kitchens", "POST", v, "Dapur ditambahkan sebagai uji kirim")) { onDone(); onClose(); } }}>Simpan</Button></>}>
      <div className="space-y-3">
        {f("name", "Nama dapur")}{f("pic_name", "Nama PIC")}{f("pic_phone", "WhatsApp PIC", { inputMode: "tel" })}
        <div><label htmlFor={`${fid}-city`} className="mb-1 block text-[14px] font-bold">Kota</label>
          <select id={`${fid}-city`} value={v.city_id} onChange={(e) => setV({ ...v, city_id: Number(e.target.value) })} className={cn(inputClass, "h-11")}>
            <option value={0}>Pilih kota</option>{cities.filter((c) => c.in_service_area).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          {errors.city_id ? <p className="mt-1 text-[13px] text-danger">{errors.city_id}</p> : null}</div>
        {f("area", "Kecamatan / area", { placeholder: "Contoh: Jatiasih" })}{f("pickup_address", "Alamat pickup", { placeholder: "Jalan, nomor rumah, RT/RW, kelurahan", autoComplete: "street-address" })}
        <p className="text-[13px] text-muted">Semua isian wajib. Alamat pickup dipakai kurir untuk menjemput paket.</p>
      </div>
    </Dialog>
  );
}

/** Admin-Penjual.jpg */
export function Kitchens() {
  const qc = useQueryClient();
  const toast = useToast();
  const { data, isLoading } = useQuery({ queryKey: ["kitchens"], queryFn: () => api<KitchenList>("/kitchens") });
  const [pick, setPick] = useState("");
  const [adding, setAdding] = useState(false);
  const current = pick || data?.items[0]?.id || "";
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["kitchens"] }); void qc.invalidateQueries({ queryKey: ["kitchen", current] }); };
  return (
    <>
      <MobileTop back="/lainnya" title="Dapur mitra" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <div className="flex items-center justify-between"><h1 className="font-heading hidden text-[36px] leading-none lg:block">Dapur mitra</h1>
          <button type="button" onClick={() => setAdding(true)} className="h-12 rounded-[11px] border border-ink/80 bg-white px-5 font-bold hover:bg-bg">+ Tambah dapur</button></div>
        {data?.applications.length ? (
          <section className="mt-5 rounded-[18px] border border-line bg-white px-5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line pb-2.5"><h2 className="text-[17px] font-bold">Pengajuan baru dari form kemitraan</h2><span className="text-[13px] text-muted">dari halaman Jadi Mitra Penjual</span></div>
            <ul className="divide-y divide-line">
              {data.applications.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2.5 py-3.5">
                  <div className="min-w-0 basis-full md:basis-0 md:flex-1">
                    <p><b className="text-[17px]">{a.kitchen_name}</b> <span className="text-[14px] text-muted">· {a.area}, {a.city_name} · {a.categories.join(", ")}</span></p>
                    <p className="text-[13px] text-muted">{a.capacity || "kapasitas —"} · PIRT {a.pirt_status || "—"} · halal {a.halal_status || "—"}</p>
                  </div>
                  <span className="num mr-auto text-[13px] text-muted md:mr-0">{dmt(a.submitted_at)}</span>
                  <WaButton phone={a.phone} text={`Halo ${a.owner_name}, terima kasih sudah mendaftar sebagai dapur mitra Frosmart. `} editable recipientName={a.owner_name}
                    className="[&>svg]:hidden" onOpened={(t) => { logWa({ template_key: "pengajuan_hubungi", phone: a.phone, text: t, entity: "kitchen_application", entity_id: a.id }); toast({ title: "WA dibuka" }); }}>Hubungi via WA</WaButton>
                  <Link href={`/dapur/pengajuan/${a.id}`} className="font-bold text-purple hover:underline">Lihat detail</Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_380px]">
          <div className="overflow-hidden rounded-[18px] border border-line bg-white">
            {isLoading ? <div className="p-5"><SkeletonList rows={3} /></div> : !data?.items.length ? <Empty title="Belum ada dapur mitra" /> : (
              <table className="w-full text-left text-[15px]">
                <thead className="border-b border-line text-[13px] text-muted"><tr><th className="px-5 py-3 font-semibold">Dapur</th><th className="py-3 font-semibold">Kota</th><th className="py-3 font-semibold">Produk</th><th className="hidden py-3 font-semibold md:table-cell">Jemput</th><th className="px-5 py-3 font-semibold">Status</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {data.items.map((k) => {
                    const [l, t] = statusChip(k.status);
                    return (
                      <tr key={k.id} className={cn("cursor-pointer hover:bg-bg", current === k.id && "bg-[#faf8ff]")} onClick={() => setPick(k.id)}>
                        <td className="px-5 py-3"><button type="button" className="font-bold" onClick={() => setPick(k.id)}>{k.name}</button></td>
                        <td className="py-3">{k.city}</td><td className="py-3">{k.products}</td>
                        <td className="hidden py-3 md:table-cell">{k.pickup.days_short ? `${k.pickup.days_short} ${k.pickup.time}` : "—"}</td>
                        <td className="px-5 py-3"><Chip tone={t}>{l}</Chip></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          {current ? (
            <div className="space-y-5">
              <KitchenPanel key={current} id={current} onSaved={refresh} />
              {(() => {
                const k = data?.items.find((x) => x.id === current);
                return k ? <KitchenMembers key={`m-${current}`} kitchenId={current} kitchenName={k.name} picName={k.pic_name} picPhone={k.pic_phone} /> : null;
              })()}
            </div>
          ) : null}
        </div>
      </div>
      {data ? <NewKitchen open={adding} onClose={() => setAdding(false)} cities={data.cities} onDone={refresh} /> : null}
    </>
  );
}

interface AppDetail {
  application: App; photos: string[]; phone_masked: string;
  checklist_items: { key: string; title: string; hint: string }[]; reject_reasons: string[]; reject_template: string;
}
const STAGES: [string, string][] = [["pengajuan", "Pengajuan masuk"], ["dihubungi", "Dihubungi"], ["cek_dapur", "Cek dapur"], ["uji_kirim", "Uji kirim"], ["aktif", "Aktif"]];
const NEXT: Record<string, [string, string]> = { pengajuan: ["dihubungi", "Tandai sudah dihubungi"], dihubungi: ["cek_dapur", "Jadwalkan cek dapur"], cek_dapur: ["uji_kirim", "Jadwalkan uji kirim"], uji_kirim: ["aktif", "Aktifkan dapur"] };

/** Admin-DapurDetail--tidak / --tolak */
export function ApplicationDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fid = useId();
  const { data, isLoading } = useQuery({ queryKey: ["application", id], queryFn: () => api<AppDetail>(`/kitchen-applications/${id}`) });
  const [check, setCheck] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const [wa, setWa] = useState<WaDraft | null>(null);
  const { save, errors, busy } = useSave();
  useEffect(() => { if (data) { setCheck(data.application.checklist ?? {}); setNotes(data.application.notes); setMsg(data.reject_template); } }, [data]);
  if (isLoading || !data) return <div className="p-8"><SkeletonList rows={5} /></div>;
  const a = data.application;
  const idx = Math.max(0, STAGES.findIndex(([k]) => k === a.stage));
  const closed = a.stage === "ditolak" || a.stage === "aktif";
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["application", id] }); void qc.invalidateQueries({ queryKey: ["kitchens"] }); };
  const patch = async (stage: string, label: string) => { if (await save(`/kitchen-applications/${id}`, "PATCH", { stage, checklist: check, notes }, label)) refresh(); };
  const done = data.checklist_items.filter((c) => check[c.key]).length;
  const rows: [string, React.ReactNode][] = [
    ["Nama dapur", <b key="n">{a.kitchen_name}</b>], ["PIC", `${a.owner_name} · ${data.phone_masked}`], ["Alamat", a.address || `${a.area}, ${a.city_name}`],
    ["Produk", `${a.categories.join(", ")}${a.product_count ? ` · ${a.product_count} jenis` : ""}`], ["Kapasitas", a.capacity || "—"], ["Freezer", a.freezer || "—"],
    ["PIRT", <span key="p">{a.pirt_status || "—"}{a.pirt_status === "sudah" ? <> · <PlaceholderChip>[NO. PIRT]</PlaceholderChip></> : null}</span>], ["Halal", a.halal_status || "—"], ["Sudah jual di", a.sells_on || "—"],
  ];
  const stageChip: Record<string, [string, ChipTone]> = { pengajuan: ["Baru", "yellow"], dihubungi: ["Dihubungi", "purple"], cek_dapur: ["Cek dapur", "yellow"], uji_kirim: ["Uji kirim", "ice"], aktif: ["Aktif", "success"], ditolak: ["Ditolak", "neutral"] };
  return (
    <>
      <MobileTop back="/dapur" title={a.kitchen_name} />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <nav aria-label="Lokasi" className="hidden text-[14px] text-muted lg:block"><Link href="/dapur" className="font-bold text-purple">Dapur mitra</Link> / Pengajuan · {a.kitchen_name}</nav>
        <div className="mt-1 flex flex-wrap items-start gap-3">
          <div className="mr-auto"><h1 className="font-heading text-[30px] leading-none sm:text-[36px]">{a.kitchen_name}</h1>
            <p className="mt-2 text-[15px] text-muted">Pengajuan dari halaman Jadi Mitra Penjual · {dmt(a.submitted_at)}</p></div>
          <Chip tone={stageChip[a.stage]?.[1]}>{stageChip[a.stage]?.[0]}</Chip>
        </div>
        <ol aria-label="Tahap pengajuan" className="mt-5 grid grid-cols-5 rounded-[18px] border border-line bg-white px-3 py-5">
          {STAGES.map(([k, l], i) => {
            const isDone = !closed ? i < idx : a.stage === "aktif" || i < idx;
            const active = !closed && i === idx;
            const log = a.stage_log?.[k];
            return (
              <li key={k} className="relative flex flex-col items-center text-center" aria-current={active ? "step" : undefined}>
                {i > 0 ? <span aria-hidden className={cn("absolute right-1/2 top-[14px] h-0.5 w-full", isDone || active ? "bg-purple" : "bg-line")} /> : null}
                <span className={cn("relative z-10 grid size-7 place-items-center rounded-full text-xs font-bold", isDone ? "bg-purple text-white" : active ? "bg-yellow ring-4 ring-yellow/30" : "border border-line bg-[#f3f2f6] text-muted")}>{isDone ? <Check size={13} strokeWidth={3} aria-hidden /> : i + 1}</span>
                <span className={cn("mt-2 text-[13px] font-bold sm:text-[15px]", !isDone && !active && "text-ink/70")}>{l}</span>
                <span className="hidden text-[13px] text-muted lg:block">{k === "pengajuan" ? dmt(a.submitted_at) : log ? `${dmt(log.at)} · ${log.by}` : ""}</span>
              </li>
            );
          })}
        </ol>
        <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_380px]">
          <section className="rounded-[18px] border border-line bg-white p-5">
            <p className="label-mono text-muted">Dari form kemitraan</p>
            <dl className="mt-2">{rows.map(([k, v]) => <div key={k} className="grid grid-cols-[150px_1fr] border-t border-line py-2 text-[15px]"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}</dl>
            {a.message ? <blockquote className="mt-3 rounded-xl bg-bg px-4 py-3 text-[15px]">“{a.message}”</blockquote> : null}
            {data.photos.length ? <div className="mt-4 grid grid-cols-2 gap-3">{data.photos.map((u, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- presigned
              <figure key={i}><img src={u} alt={`Foto produk ${i + 1}`} className="aspect-[16/9] w-full rounded-xl object-cover" /><figcaption className="mt-1 text-[12px] text-muted">Foto produk</figcaption></figure>))}</div> : null}
          </section>
          <aside className="space-y-4">
            <section className="rounded-[18px] border border-line bg-white p-5">
              <h2 className="text-[17px] font-bold">Checklist onboarding</h2>
              <ul className="mt-2 divide-y divide-line">
                {data.checklist_items.map((c) => (
                  <li key={c.key}><label className="flex cursor-pointer gap-3 py-2.5">
                    <input type="checkbox" checked={!!check[c.key]} disabled={closed} onChange={(e) => setCheck({ ...check, [c.key]: e.target.checked })} className="mt-1 size-[18px] shrink-0 accent-purple" />
                    <span><b className="block text-[15px]">{c.title}</b><span className="text-[13px] text-muted">{c.hint}</span></span></label></li>
                ))}
              </ul>
              <p className="mt-1 text-[13px] text-muted">{done} dari {data.checklist_items.length} selesai</p>
            </section>
            <section className="rounded-[18px] border border-line bg-white p-5">
              <h2 className="text-[17px] font-bold">Keputusan</h2>
              <label htmlFor={`${fid}-n`} className="mb-1 mt-3 block text-[14px] font-bold">Catatan internal</label>
              <textarea id={`${fid}-n`} rows={2} value={notes} disabled={closed} onChange={(e) => setNotes(e.target.value)} className={cn(inputClass, "h-auto py-2")} />
              {!closed ? (
                <>
                  <div className="mt-3 flex flex-wrap gap-2.5">
                    <Button loading={busy} onClick={() => patch(NEXT[a.stage]![0], a.stage === "uji_kirim" ? "Dapur diaktifkan (status uji kirim di daftar dapur)" : "Tahap pengajuan diperbarui")}>{NEXT[a.stage]![1]}</Button>
                    <WaButton phone={a.phone} text={`Halo ${a.owner_name}, `} editable recipientName={a.owner_name} className="[&>svg]:hidden"
                      onOpened={(t) => { logWa({ template_key: "pengajuan_chat", phone: a.phone, text: t, entity: "kitchen_application", entity_id: id }); toast({ title: "WA dibuka" }); }}>Chat PIC</WaButton>
                    <Button variant="outline" className="border-line" loading={busy} onClick={() => patch(a.stage, "Checklist & catatan tersimpan")}>Simpan checklist</Button>
                  </div>
                  <button type="button" onClick={() => setRejecting(true)} className="mt-2.5 h-11 rounded-[11px] border border-danger/40 px-4 font-bold text-danger hover:bg-danger-soft">Tolak pengajuan</button>
                  <p className="mt-3 rounded-xl bg-ice px-4 py-3 text-[14px] text-ice-ink"><span className="label-mono mr-2">Info</span>Menolak menyiapkan pesan WA sopan ke PIC dengan alasan yang dipilih (dibuka manual). Data pengajuan tetap tersimpan.</p>
                </>
              ) : <p className="mt-3 rounded-xl bg-bg px-4 py-3 text-[14px]">{a.stage === "aktif" ? "Pengajuan selesai: dapur sudah dibuat. Lengkapi produk dan jadwal jemput di menu Dapur mitra." : "Pengajuan ditolak."}</p>}
              {wa ? <div className="mt-3"><WaButton phone={wa.phone} text={wa.text} editable recipientName={a.owner_name} onOpened={(t) => { logWa({ ...wa, text: t }); toast({ title: "WA dibuka" }); }}>Kirim pesan penolakan via WA</WaButton></div> : null}
            </section>
          </aside>
        </div>
      </div>
      <Dialog open={rejecting} onClose={() => setRejecting(false)} title={`Tolak pengajuan ${a.kitchen_name}?`}
        footer={<><Button variant="outline" onClick={() => setRejecting(false)}>Batal</Button>
          <Button variant="danger" loading={busy} onClick={async () => {
            const r = await save<{ wa: WaDraft }>(`/kitchen-applications/${id}/reject`, "POST", { reason, message: msg }, "Pengajuan ditolak");
            if (r) { setRejecting(false); setWa(r.wa); refresh(); }
          }}>Tolak &amp; siapkan pesan</Button></>}>
        <label htmlFor={`${fid}-r`} className="mb-1 block text-[15px] font-bold">Alasan</label>
        <select id={`${fid}-r`} value={reason} onChange={(e) => setReason(e.target.value)} className={cn(inputClass, "h-12")} aria-invalid={!!errors.reason}><option value="">Pilih alasan…</option>{data.reject_reasons.map((r) => <option key={r}>{r}</option>)}</select>
        {errors.reason ? <p className="mt-1 text-[13px] text-danger">{errors.reason}</p> : null}
        <label htmlFor={`${fid}-m`} className="mb-1 mt-4 block text-[15px] font-bold">Pesan ke PIC (WhatsApp)</label>
        <textarea id={`${fid}-m`} rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} className={cn(inputClass, "h-auto py-2.5")} />
      </Dialog>
    </>
  );
}

