"use client";

import { useEffect, useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ConfirmDialog, Dialog, PlaceholderChip, SkeletonList, WaButton, cn, inputClass, rupiah, useToast } from "@frosmart/ui";
import { api } from "@/lib/api-client";
import type { Bank, WaDraft } from "@/lib/types";
import { useSave } from "@/lib/useSave";
import { Toggle } from "./Products";
import { MobileTop } from "./Shell";
import { logWa } from "./wa";
import { withBase } from "@/lib/base-path";

const PH = ({ v }: { v: string }) => (v.startsWith("[") ? <PlaceholderChip>{v}</PlaceholderChip> : <>{v}</>);
const TEMPLATE_LABELS: Record<string, string> = {
  pembayaran_diterima: "Pembayaran diterima", bukti_ditolak: "Bukti transfer ditolak", pengingat_bayar: "Pengingat bayar",
  dikirim: "Info resi / dikirim", refund_selesai: "Refund selesai", pesanan_dibatalkan: "Pesanan dibatalkan", pencairan_dapur: "Pencairan dapur", pengajuan_ditolak: "Penolakan pengajuan dapur",
};

interface PaySettings { banks: (Bank & { sort_order: number; active: boolean })[]; settings: { payment_deadline_hours: number; verification_hours: string; auto_complete_days: number; unique_code_enabled: boolean; wa_templates: Record<string, string> } }

function BankDialog({ bank, onClose, onDone }: { bank: PaySettings["banks"][number] | "new"; onClose: () => void; onDone: () => void }) {
  const fid = useId();
  const isNew = bank === "new";
  const [v, setV] = useState(isNew ? { bank: "", account_no: "", account_name: "", sort_order: 9, active: true } : { bank: bank.bank, account_no: bank.account_no, account_name: bank.account_name, sort_order: bank.sort_order, active: bank.active });
  const { save, errors, busy } = useSave();
  const [confirm, setConfirm] = useState(false);
  const f = (k: "bank" | "account_no" | "account_name", l: string) => (
    <div><label htmlFor={`${fid}-${k}`} className="mb-1 block text-[14px] font-bold">{l}</label>
      <input id={`${fid}-${k}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={cn(inputClass, "h-11", k === "account_no" && "font-mono")} />
      {errors[k] ? <p className="mt-1 text-[13px] text-danger">{errors[k]}</p> : null}</div>
  );
  const submit = async () => { if (await save(isNew ? "/bank-accounts" : `/bank-accounts/${bank.id}`, isNew ? "POST" : "PUT", v, isNew ? "Rekening ditambahkan" : "Rekening tersimpan")) { setConfirm(false); onDone(); onClose(); } else setConfirm(false); };
  return (
    <>
      <Dialog open onClose={onClose} title={isNew ? "Tambah rekening" : "Edit rekening"} footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={() => setConfirm(true)}>Simpan</Button></>}>
        <div className="space-y-3">{f("bank", "Nama bank")}{f("account_no", "Nomor rekening")}{f("account_name", "Atas nama (usaha Frosmart)")}
          <div className="flex items-center gap-3"><label htmlFor={`${fid}-o`} className="text-[14px] font-bold">Urutan</label>
            <input id={`${fid}-o`} type="number" min={1} max={9} value={v.sort_order} onChange={(e) => setV({ ...v, sort_order: Number(e.target.value) })} className={cn(inputClass.replace("w-full ", ""), "h-11 w-20")} />
            <span className="ml-auto flex items-center gap-2 text-[14px]">Aktif <Toggle on={v.active} label="Rekening aktif" onChange={(a) => setV({ ...v, active: a })} /></span></div>
        </div>
      </Dialog>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={submit} loading={busy} title="Simpan rekening tujuan transfer?" confirmLabel="Ya, simpan" requireCheck="Rekening ini atas nama usaha Frosmart">
        Rekening aktif langsung tampil di halaman transfer pembeli. Pastikan nomor dan nama pemiliknya benar.
      </ConfirmDialog>
    </>
  );
}

/** Admin-Rekening.jpg */
export function PaymentSettings() {
  const qc = useQueryClient();
  const fid = useId();
  const { data } = useQuery({ queryKey: ["pay-settings"], queryFn: () => api<PaySettings>("/payment-settings") });
  const [v, setV] = useState<PaySettings["settings"] | null>(null);
  const [tpl, setTpl] = useState("pembayaran_diterima");
  const [edit, setEdit] = useState<PaySettings["banks"][number] | "new" | null>(null);
  const { save, errors, busy } = useSave();
  useEffect(() => { if (data) setV(data.settings); }, [data]);
  if (!data || !v) return <div className="p-8"><SkeletonList rows={4} /></div>;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["pay-settings"] });
  return (
    <>
      <MobileTop back="/lainnya" title="Rekening & aturan" />
      <div className="max-w-[1080px] px-4 py-4 sm:px-8 sm:py-7">
        <h1 className="font-heading hidden text-[36px] leading-none lg:block">Rekening &amp; aturan pembayaran</h1>
        <p className="mt-2 text-[15px] text-muted">Rekening yang aktif tampil di halaman transfer pembeli. Gunakan hanya rekening atas nama usaha Frosmart.</p>
        <section className="mt-5 overflow-hidden rounded-[18px] border border-line bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4"><h2 className="text-[17px] font-bold">Rekening tujuan transfer</h2>
            <button type="button" onClick={() => setEdit("new")} className="h-11 whitespace-nowrap rounded-[11px] border border-ink/80 px-4 font-bold hover:bg-bg">+ Tambah rekening</button></div>
          <ul className="divide-y divide-line">
            {data.banks.map((b) => (
              <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-5 py-4 sm:flex sm:items-center">
                <div className="min-w-0 space-y-1.5 sm:flex sm:flex-1 sm:items-center sm:gap-4 sm:space-y-0">
                  <span className="block sm:w-[150px] sm:shrink-0"><PH v={b.bank} /></span>
                  <div className="min-w-0"><p className="break-words font-mono text-[16px] font-semibold sm:text-[17px]"><PH v={b.account_no} /></p><p className="break-words text-[13px] text-muted">a.n. {b.account_name} · urutan {b.sort_order}</p></div>
                </div>
                <div className="flex items-center gap-3">
                <span className="flex items-center gap-2 text-[14px] text-muted"><span className="hidden lg:inline">{b.active ? "Aktif" : "Nonaktif"}</span>
                  <Toggle on={b.active} label={`Aktifkan ${b.bank}`} onChange={async (a) => { if (await save(`/bank-accounts/${b.id}`, "PUT", { ...b, active: a }, a ? "Rekening diaktifkan" : "Rekening dinonaktifkan")) refresh(); }} /></span>
                <button type="button" onClick={() => setEdit(b)} className="font-bold text-purple hover:underline">Edit</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="mt-5 rounded-[18px] border border-line bg-white p-5">
          <h2 className="text-[17px] font-bold">Aturan pembayaran</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div><label htmlFor={`${fid}-d`} className="mb-1 block text-[14px] font-bold">Batas waktu transfer</label>
              <select id={`${fid}-d`} value={v.payment_deadline_hours} onChange={(e) => setV({ ...v, payment_deadline_hours: Number(e.target.value) })} className={cn(inputClass, "h-12")}>
                {[24, 12, 6].map((h) => <option key={h} value={h}>{h} jam setelah checkout</option>)}</select></div>
            <div><label htmlFor={`${fid}-h`} className="mb-1 block text-[14px] font-bold">Jam verifikasi admin</label>
              <input id={`${fid}-h`} value={v.verification_hours} onChange={(e) => setV({ ...v, verification_hours: e.target.value })} className={cn(inputClass, "h-12")} /></div>
            <div><label htmlFor={`${fid}-a`} className="mb-1 block text-[14px] font-bold">Selesai otomatis setelah diterima</label>
              <select id={`${fid}-a`} value={v.auto_complete_days} onChange={(e) => setV({ ...v, auto_complete_days: Number(e.target.value) })} className={cn(inputClass, "h-12")}>
                {[1, 2, 3, 5, 7].map((d) => <option key={d} value={d}>{d} hari</option>)}</select></div>
          </div>
          <label className="mt-4 flex cursor-pointer gap-3 rounded-xl border border-line p-4">
            <input type="checkbox" checked={v.unique_code_enabled} onChange={(e) => setV({ ...v, unique_code_enabled: e.target.checked })} className="mt-1 size-[18px] accent-purple" />
            <span><b className="block">Tambahkan kode unik 3 digit (001–499)</b><span className="text-[14px] text-muted">Nominal transfer jadi unik per pesanan, misalnya {rupiah(255137)}, supaya mudah dicocokkan dengan mutasi. Kode unik masuk ke pendapatan Frosmart.</span></span>
          </label>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="min-w-[240px]"><label htmlFor={`${fid}-tk`} className="mb-1 block text-[14px] font-bold">Template WhatsApp</label>
              <select id={`${fid}-tk`} value={tpl} onChange={(e) => setTpl(e.target.value)} className={cn(inputClass, "h-12")}>
                {Object.keys(v.wa_templates).map((k) => <option key={k} value={k}>{TEMPLATE_LABELS[k] ?? k}</option>)}</select></div>
            <p className="pb-3 text-[13px] text-muted">Placeholder: {"{nama} {no_pesanan} {nominal} {batas_waktu} {alasan} {resi} {kurir} {hp_kurir} {eta} {link_pesanan}"}</p>
          </div>
          <label htmlFor={`${fid}-t`} className="sr-only">{TEMPLATE_LABELS[tpl]}</label>
          <textarea id={`${fid}-t`} rows={3} value={v.wa_templates[tpl] ?? ""} onChange={(e) => setV({ ...v, wa_templates: { ...v.wa_templates, [tpl]: e.target.value } })} className={cn(inputClass, "mt-2 h-auto py-2.5")} />
          {Object.entries(errors).map(([k, m]) => <p key={k} className="mt-1 text-[13px] text-danger">{m}</p>)}
          <Button className="mt-4 h-12 px-6" loading={busy} onClick={async () => { if (await save("/payment-settings", "PUT", v, "Pengaturan tersimpan")) refresh(); }}>Simpan pengaturan</Button>
        </section>
      </div>
      {edit ? <BankDialog bank={edit} onClose={() => setEdit(null)} onDone={refresh} /> : null}
    </>
  );
}

/* ---------- Ongkir, area & jadwal ---------- */

interface City { id: number; name: string; province?: string; active: boolean; in_service_area: boolean; inactive_reason: string | null }
interface Rate { origin_city_id: number; dest_city_id: number; price: number; courier_cost_min: number; courier_cost_max: number; duration_minutes: number }
interface Rules { base_weight_kg: number; extra_per_kg: number; max_duration_minutes: number; ice_gel_threshold_minutes: number; ice_gel_many: number; ice_gel_few: number }
interface ShippingData {
  cities: City[]; rates: Rate[]; origins: { id: number; name: string }[]; kitchens: { id: string; name: string; city: string }[];
  schedules: { kitchen_id: string; weekday: number; pickup_at: string }[];
  holidays: { id: number; day: string; end_day: string; note: string; kitchen_id: string | null; kitchen_name: string }[];
  requests: { keyword: string; requesters: number; cities: string; last_at: string; status: string; forwarded: number; restock: boolean }[];
  rules: Rules; pickup_buffer_minutes: number | null;
}
const HARI = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dm = (iso: string) => { const d = new Date(iso.length === 10 ? `${iso}T00:00:00+07:00` : iso); const w = new Date(d.getTime() + 7 * 3600_000); return `${w.getUTCDate()} ${BULAN[w.getUTCMonth()]}`; };
const rb = (n: number) => `${Math.round(n / 1000)}`;
const durText = (m: number) => `±${String(Math.round((m / 60) * 10) / 10).replace(".", ",")} jam`;

function RateDialog({ dest, data, onClose, onDone }: { dest: City; data: ShippingData; onClose: () => void; onDone: () => void }) {
  const [vals, setVals] = useState(() => Object.fromEntries(data.origins.map((o) => {
    const r = data.rates.find((x) => x.origin_city_id === o.id && x.dest_city_id === dest.id);
    return [o.id, { price: r?.price ?? 0, min: r?.courier_cost_min ?? 0, max: r?.courier_cost_max ?? 0, dur: r?.duration_minutes ?? 120 }];
  })) as Record<number, { price: number; min: number; max: number; dur: number }>);
  const { save, busy } = useSave();
  return (
    <Dialog open onClose={onClose} title={`Tarif ke ${dest.name}`} footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button loading={busy} onClick={async () => {
      for (const o of data.origins) {
        const x = vals[o.id]!;
        if (!x.price) continue;
        if (!(await save("/shipping/rates", "PUT", { origin_city_id: o.id, dest_city_id: dest.id, price: x.price, courier_cost_min: x.min, courier_cost_max: x.max, duration_minutes: x.dur }, "Tarif tersimpan", { quiet: true }))) return;
      }
      onDone(); onClose();
    }}>Simpan</Button></>}>
      <div className="space-y-4">
        {data.origins.map((o) => {
          const x = vals[o.id]!;
          const n = (k: keyof typeof x, l: string) => (
            <label className="text-[13px] font-bold">{l}<input inputMode="numeric" value={x[k]} onChange={(e) => setVals({ ...vals, [o.id]: { ...x, [k]: Number(e.target.value.replace(/\D/g, "")) } })} className={cn(inputClass, "mt-1 h-10")} /></label>
          );
          return <fieldset key={o.id}><legend className="mb-1.5 font-bold">Dari {o.name}</legend><div className="grid grid-cols-4 gap-2">{n("price", "Tarif (Rp)")}{n("min", "Kurir min")}{n("max", "Kurir maks")}{n("dur", "Lama (mnt)")}</div></fieldset>;
        })}
      </div>
    </Dialog>
  );
}

/** Admin-Ongkir--ongkir / --jadwal / --permintaan */
export function ShippingSettings({ tab }: { tab: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fid = useId();
  const { data } = useQuery({ queryKey: ["shipping"], queryFn: () => api<ShippingData>("/shipping") });
  const { save, busy } = useSave();
  const [rules, setRules] = useState<Rules | null>(null);
  const [buffer, setBuffer] = useState(60);
  const [rateFor, setRateFor] = useState<City | null>(null);
  const [newCity, setNewCity] = useState<string | null>(null);
  const [sim, setSim] = useState({ kitchen: "", dest: 0, kg: "2,4" });
  const [editSlot, setEditSlot] = useState<{ kitchen: string; name: string; weekday: number; time: string } | null>(null);
  const [hol, setHol] = useState<null | { day: string; end_day: string; note: string; kitchen_id: string }>(null);
  const [waList, setWaList] = useState<WaDraft[] | null>(null);
  useEffect(() => { if (data) { setRules(data.rules); setBuffer(data.pickup_buffer_minutes ?? 60); if (!sim.kitchen) setSim({ kitchen: data.kitchens[0]?.id ?? "", dest: data.cities[0]?.id ?? 0, kg: "2,4" }); } }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || !rules) return <div className="p-8"><SkeletonList rows={5} /></div>;
  const refresh = () => void qc.invalidateQueries({ queryKey: ["shipping"] });
  const served = data.cities.filter((c) => c.in_service_area);
  const rate = (o: number, d: number) => data.rates.find((r) => r.origin_city_id === o && r.dest_city_id === d);
  const tooLong = served.filter((c) => c.active && data.origins.some((o) => (rate(o.id, c.id)?.duration_minutes ?? 0) > rules.max_duration_minutes));
  const inactive = served.filter((c) => !c.active);
  const simKitchen = data.kitchens.find((k) => k.id === sim.kitchen);
  const simOrigin = data.origins.find((o) => o.name === simKitchen?.city);
  const simRate = simOrigin ? rate(simOrigin.id, sim.dest) : undefined;
  const kg = Number(sim.kg.replace(",", ".")) || 0;
  const fee = simRate ? simRate.price + Math.max(0, Math.ceil(kg - rules.base_weight_kg)) * rules.extra_per_kg : 0;
  const tabs: [string, string][] = [["ongkir", "Ongkir & area"], ["jadwal", "Jadwal jemput"], ["permintaan", `Permintaan produk · ${data.requests.length}`]];
  const card = "rounded-[18px] border border-line bg-white";
  const reqChip = (s: string, n: number, f: number): [string, "yellow" | "purple" | "success"] => s === "tersedia" ? [`Tersedia · ${n} orang dikabari`, "success"] : s === "diteruskan" ? [`Diteruskan ke ${f || 1} dapur`, "purple"] : ["Baru", "yellow"];
  return (
    <>
      <MobileTop back="/lainnya" title="Ongkir, area & jadwal" />
      <div className="px-4 py-4 sm:px-8 sm:py-7">
        <h1 className="font-heading hidden text-[36px] leading-none lg:block">Ongkir, area &amp; jadwal</h1>
        <nav aria-label="Bagian" className="mt-5 flex gap-2 overflow-x-auto">
          {tabs.map(([k, l]) => <a key={k} href={withBase(`/pengiriman?tab=${k}`)} aria-current={tab === k ? "page" : undefined} className={cn("flex h-10 shrink-0 items-center rounded-full border px-4 text-[15px] font-bold", tab === k ? "border-ink bg-ink text-white" : "border-line bg-white")}>{l}</a>)}
        </nav>

        {tab === "ongkir" ? (
          <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_360px]">
            <div className="min-w-0 space-y-4">
              <section tabIndex={0} className={cn(card, "overflow-x-auto")}>
                <div className="flex items-center justify-between px-5 py-4"><h2 className="text-[17px] font-bold">Area layanan &amp; tarif per kiriman</h2>
                  <button type="button" onClick={() => setNewCity("")} className="h-11 rounded-[11px] border border-ink/80 px-4 font-bold hover:bg-bg">+ Tambah kota</button></div>
                <table className="w-full min-w-[640px] text-left text-[15px]">
                  <thead className="border-y border-line text-[13px] text-muted"><tr><th className="px-5 py-2.5 font-semibold">Kota tujuan</th>{data.origins.map((o) => <th key={o.id} className="py-2.5 text-right font-semibold">Dari {o.name.replace(/^Kota |^Kab\. /, "")}</th>)}<th className="py-2.5 pl-6 text-right font-semibold">Biaya kurir (perkiraan)</th><th className="py-2.5 pl-6 font-semibold">Lama antar</th><th className="px-5 py-2.5 font-semibold">Aktif</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {served.map((c) => {
                      const rs = data.origins.map((o) => rate(o.id, c.id));
                      const first = rs.find(Boolean);
                      return (
                        <tr key={c.id}>
                          <td className="px-5 py-3"><button type="button" onClick={() => setRateFor(c)} className="font-bold hover:underline">{c.name}</button></td>
                          {rs.map((r, i) => <td key={i} className="py-3 text-right">{r ? rupiah(r.price) : <button type="button" onClick={() => setRateFor(c)} className="text-[13px] font-bold text-purple">+ isi</button>}</td>)}
                          <td className="py-3 pl-6 text-right">{first ? `Rp${rb(first.courier_cost_min)}–${rb(first.courier_cost_max)}rb` : "—"}</td>
                          <td className="py-3 pl-6">{first ? durText(first.duration_minutes) : "—"}</td>
                          <td className="px-5 py-3"><Toggle on={c.active} label={`Aktifkan ${c.name}`} onChange={async (a) => { if (await save(`/cities/${c.id}`, "PATCH", { active: a, reason: a ? "" : "Dinonaktifkan admin" }, a ? `${c.name} diaktifkan` : `${c.name} dinonaktifkan`)) refresh(); }} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
              {inactive.length || tooLong.length ? (
                <p className="rounded-xl bg-warn-soft px-4 py-3 text-[14px] text-warn"><span className="label-mono mr-2">Perhatian</span>
                  {[...inactive.map((c) => `${c.name} nonaktif${c.inactive_reason ? `: ${c.inactive_reason.toLowerCase()}` : ""}.`), ...tooLong.map((c) => `${c.name}: lama antar dari salah satu asal lebih dari ${rules.max_duration_minutes / 60} jam.`)].join(" ")} Pembeli dari kota nonaktif tetap bisa menyimpan alamat, tapi tidak bisa checkout.</p>
              ) : null}
              <section className={cn(card, "p-5")}>
                <h2 className="text-[17px] font-bold">Simulasi ongkir</h2>
                <div className="mt-3 flex flex-wrap gap-3">
                  <label className="text-[14px] font-bold">Dari dapur<select value={sim.kitchen} onChange={(e) => setSim({ ...sim, kitchen: e.target.value })} className={cn(inputClass, "mt-1 h-12")}>{data.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name} ({k.city})</option>)}</select></label>
                  <label className="text-[14px] font-bold">Ke<select value={sim.dest} onChange={(e) => setSim({ ...sim, dest: Number(e.target.value) })} className={cn(inputClass, "mt-1 h-12")}>{served.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
                  <label className="text-[14px] font-bold">Berat kirim (kg)<input value={sim.kg} onChange={(e) => setSim({ ...sim, kg: e.target.value })} className={cn(inputClass, "mt-1 h-12")} /></label>
                </div>
                <p className="mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-bg px-4 py-3"><span className="flex-1 text-muted">Ditagih ke pembeli</span>
                  {simRate ? <><b className="font-heading text-[26px]">{rupiah(fee)}</b><span className="text-[13px] text-muted">perkiraan biaya kurir Rp{rb(simRate.courier_cost_min)}–{rb(simRate.courier_cost_max)}rb</span></> : <span className="text-muted">Tarif belum diisi</span>}</p>
              </section>
            </div>
            <section className={cn(card, "space-y-3 p-5")}>
              <h2 className="text-[17px] font-bold">Aturan ongkir</h2>
              <label className="block text-[14px] font-bold">Tarif di atas berlaku untuk berat kirim sampai<input value={`${rules.base_weight_kg} kg`} onChange={(e) => setRules({ ...rules, base_weight_kg: Number(e.target.value.replace(/\D/g, "")) || 0 })} className={cn(inputClass, "mt-1 h-12")} /></label>
              <label className="block text-[14px] font-bold">Tambahan per kg berikutnya<input value={`Rp${rules.extra_per_kg.toLocaleString("id-ID")}`} onChange={(e) => setRules({ ...rules, extra_per_kg: Number(e.target.value.replace(/\D/g, "")) || 0 })} className={cn(inputClass, "mt-1 h-12")} /></label>
              <label className="block text-[14px] font-bold">Lama antar maksimal
                <select value={rules.max_duration_minutes} onChange={(e) => setRules({ ...rules, max_duration_minutes: Number(e.target.value) })} className={cn(inputClass, "mt-1 h-12")}>{[120, 150, 180, 240].map((m) => <option key={m} value={m}>{m / 60} jam (lebih dari ini tidak dijual)</option>)}</select>
                <span className="mt-1 block text-[12px] font-normal text-muted">Tujuan dengan perkiraan lebih lama otomatis nonaktif agar produk tetap beku.</span></label>
              <label className="block text-[14px] font-bold">Ice gel per box
                <select value={`${rules.ice_gel_many}-${rules.ice_gel_few}-${rules.ice_gel_threshold_minutes}`} onChange={(e) => { const [m, f, t] = e.target.value.split("-").map(Number); setRules({ ...rules, ice_gel_many: m!, ice_gel_few: f!, ice_gel_threshold_minutes: t! }); }} className={cn(inputClass, "mt-1 h-12")}>
                  <option value="3-2-120">3 pak (&gt; 2 jam) · 2 pak (≤ 2 jam)</option><option value="4-2-120">4 pak (&gt; 2 jam) · 2 pak (≤ 2 jam)</option><option value="3-3-120">Selalu 3 pak</option></select></label>
              <Button className="h-11" loading={busy} onClick={async () => { if (await save("/shipping/rules", "PUT", { rules, pickup_buffer_minutes: buffer }, "Aturan ongkir tersimpan")) refresh(); }}>Simpan aturan</Button>
            </section>
          </div>
        ) : null}

        {tab === "jadwal" ? (
          <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[1fr_360px]">
            <div className="min-w-0 space-y-4">
              <section tabIndex={0} className={cn(card, "overflow-x-auto")}>
                <div className="flex items-center justify-between px-5 py-4"><h2 className="text-[17px] font-bold">Jadwal jemput mingguan</h2><span className="text-[13px] text-muted">klik jam untuk mengubah</span></div>
                <table className="w-full min-w-[620px] text-[15px]">
                  <thead className="border-y border-line text-[13px] text-muted"><tr><th className="px-5 py-2.5 text-left font-semibold">Dapur</th>{HARI.map((h) => <th key={h} className="py-2.5 font-semibold">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.kitchens.map((k) => (
                      <tr key={k.id}><td className="px-5 py-3 font-bold">{k.name}</td>
                        {HARI.map((h, i) => {
                          const sc = data.schedules.find((x) => x.kitchen_id === k.id && x.weekday === i + 1);
                          const t = sc?.pickup_at.slice(0, 5).replace(":", ".");
                          return <td key={h} className="px-1 py-2 text-center"><button type="button" onClick={() => setEditSlot({ kitchen: k.id, name: k.name, weekday: i + 1, time: t ?? "" })} aria-label={`${k.name} ${h}: ${t ?? "libur"}`}
                            className={cn("num h-9 w-[62px] rounded-lg text-[14px]", t ? "bg-purple-soft font-semibold text-purple" : "border border-dashed border-line text-muted")}>{t ?? "libur"}</button></td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section className={cn(card, "p-5")}>
                <h2 className="text-[17px] font-bold">Batas waktu pembayaran → jemput</h2>
                <p className="mt-3 rounded-xl bg-ice px-4 py-3 text-[14px] text-ice-ink"><span className="label-mono mr-2">Info</span>Pembayaran yang terverifikasi paling lambat {buffer / 60 >= 1 ? `${buffer / 60} jam` : `${buffer} menit`} sebelum jam jemput ikut dijemput hari itu. Setelahnya, ikut jadwal jemput berikutnya. Info ini tampil ke pembeli di checkout.</p>
                <label className="mt-3 inline-block text-[14px] font-bold">Jeda minimal verifikasi → jemput
                  <select value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} className={cn(inputClass, "mt-1 h-12 w-auto")}>{[30, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m < 60 ? `${m} menit` : `${m / 60} jam`}</option>)}</select></label>
                <Button className="ml-3 h-12" loading={busy} onClick={async () => { if (await save("/shipping/rules", "PUT", { rules, pickup_buffer_minutes: buffer }, "Jeda tersimpan")) refresh(); }}>Simpan</Button>
              </section>
            </div>
            <section className={cn(card, "p-5")}>
              <div className="flex items-center justify-between"><h2 className="text-[17px] font-bold">Libur &amp; penutupan</h2><button type="button" onClick={() => setHol({ day: "", end_day: "", note: "", kitchen_id: "" })} className="font-bold text-purple">+ Tambah</button></div>
              <ul className="mt-2 divide-y divide-line">
                {data.holidays.length ? data.holidays.map((h) => (
                  <li key={h.id} className="flex gap-3 py-2.5"><span className="num w-[80px] text-[13px] text-muted">{h.end_day !== h.day ? `${dm(h.day).split(" ")[0]}–${dm(h.end_day)}` : dm(h.day)}</span>
                    <span className="flex-1"><b className="block">{h.kitchen_name || h.note}</b><span className="text-[13px] text-muted">{h.kitchen_name ? h.note : "Semua dapur · tidak ada jemput"}</span></span>
                    <button type="button" aria-label="Hapus libur" onClick={async () => { if (await save(`/holidays/${h.id}`, "DELETE", undefined, "Libur dihapus")) refresh(); }} className="text-[13px] font-bold text-danger">Hapus</button></li>
                )) : <li className="py-3 text-[14px] text-muted">Belum ada libur terjadwal.</li>}
              </ul>
              <p className="mt-3 rounded-xl bg-yellow-soft px-4 py-3 text-[14px] text-yellow-ink"><span className="label-mono mr-2">Catatan</span>Saat libur, checkout tetap buka; pembeli diberi tahu tanggal jemput terdekat.</p>
            </section>
          </div>
        ) : null}

        {tab === "permintaan" ? (
          <div className="mt-5 space-y-4">
            <section tabIndex={0} className={cn(card, "overflow-x-auto")}>
              <div className="flex items-center justify-between px-5 py-4"><h2 className="text-[17px] font-bold">Permintaan produk dari pencarian</h2><span className="text-[13px] text-muted">dari tombol “Minta produk ini” dan “Ingatkan saat ada”</span></div>
              {data.requests.length === 0 ? <p className="px-5 pb-5 text-muted">Belum ada permintaan.</p> : (
                <table className="w-full min-w-[720px] text-left text-[15px]">
                  <thead className="border-y border-line text-[13px] text-muted"><tr><th className="px-5 py-2.5 font-semibold">Yang dicari</th><th className="py-2.5 text-right font-semibold">Peminta</th><th className="py-2.5 pl-6 font-semibold">Kota</th><th className="py-2.5 font-semibold">Terakhir</th><th className="py-2.5 font-semibold">Status</th><th className="px-5 py-2.5"><span className="sr-only">Aksi</span></th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {data.requests.map((r) => {
                      const [l, t] = reqChip(r.status, r.requesters, r.forwarded);
                      return (
                        <tr key={r.keyword}>
                          <td className="px-5 py-3 font-bold">“{r.keyword}”{r.restock ? <span className="ml-2 text-[12px] font-normal text-muted">stok habis</span> : null}</td>
                          <td className="py-3 text-right">{r.requesters}</td><td className="py-3 pl-6">{r.cities || "—"}</td><td className="py-3">{dm(r.last_at)}</td>
                          <td className="py-3"><Chip tone={t}>{l}</Chip></td>
                          <td className="px-5 py-3 text-right">
                            <button type="button" className="mr-3 font-bold text-purple hover:underline" onClick={async () => { if (await save("/product-requests/status", "POST", { keyword: r.keyword, status: "diteruskan", kitchens: r.forwarded + 1 }, "Ditandai diteruskan ke dapur")) refresh(); }}>Teruskan ke dapur</button>
                            <button type="button" className="font-bold text-purple hover:underline" onClick={async () => { const res = await save<{ wa: WaDraft[] }>("/product-requests/status", "POST", { keyword: r.keyword, status: "tersedia" }, "Ditandai tersedia"); if (res) { setWaList(res.wa); refresh(); } }}>Tandai tersedia</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>
            <p className="rounded-xl bg-ice px-4 py-3 text-[14px] text-ice-ink"><span className="label-mono mr-2">Info</span>“Tandai tersedia” menyiapkan pesan WhatsApp untuk setiap peminta yang punya akun. Buka dan kirim satu per satu (tidak ada pengiriman otomatis).</p>
          </div>
        ) : null}
      </div>

      {rateFor ? <RateDialog dest={rateFor} data={data} onClose={() => setRateFor(null)} onDone={refresh} /> : null}
      {newCity !== null ? (
        <Dialog open onClose={() => setNewCity(null)} title="Tambah kota ke area layanan" footer={<><Button variant="outline" onClick={() => setNewCity(null)}>Batal</Button>
          <Button loading={busy} onClick={async () => { if (await save("/cities", "POST", { name: newCity }, "Kota ditambahkan. Isi tarifnya.")) { setNewCity(null); refresh(); } }}>Simpan</Button></>}>
          <label htmlFor={`${fid}-c`} className="mb-1 block text-[14px] font-bold">Nama kota / kabupaten</label>
          <input id={`${fid}-c`} value={newCity} onChange={(e) => setNewCity(e.target.value)} placeholder="Ketik lalu pilih, mis. Kota Surabaya" list={`${fid}-cl`} autoComplete="off" className={cn(inputClass, "h-12")} />
          <datalist id={`${fid}-cl`}>
            {data.cities.filter((c) => !c.in_service_area).map((c) => <option key={c.id} value={c.name}>{c.province ?? ""}</option>)}
          </datalist>
          <p className="mt-2 text-[13px] text-muted">Pilih dari daftar kabupaten/kota se-Indonesia. Setelah ditambahkan, isi tarif ongkir dari setiap kota asal dapur. Pembeli baru bisa checkout ke kota ini setelah tarifnya ada.</p>
        </Dialog>
      ) : null}
      {editSlot ? (
        <Dialog open onClose={() => setEditSlot(null)} title={`${editSlot.name} · ${HARI[editSlot.weekday - 1]}`} footer={<>
          <Button variant="outline" onClick={async () => { if (await save("/pickup-schedules", "PUT", { kitchen_id: editSlot.kitchen, weekday: editSlot.weekday, time: "" }, "Jadwal diubah jadi libur")) { setEditSlot(null); refresh(); } }}>Jadikan libur</Button>
          <Button loading={busy} onClick={async () => { if (await save("/pickup-schedules", "PUT", { kitchen_id: editSlot.kitchen, weekday: editSlot.weekday, time: editSlot.time }, "Jam jemput tersimpan")) { setEditSlot(null); refresh(); } }}>Simpan</Button></>}>
          <label htmlFor={`${fid}-j`} className="mb-1 block text-[14px] font-bold">Jam jemput</label>
          <input id={`${fid}-j`} value={editSlot.time} placeholder="11.00" onChange={(e) => setEditSlot({ ...editSlot, time: e.target.value })} className={cn(inputClass, "num h-12")} />
        </Dialog>
      ) : null}
      {hol ? (
        <Dialog open onClose={() => setHol(null)} title="Tambah libur / penutupan" footer={<><Button variant="outline" onClick={() => setHol(null)}>Batal</Button>
          <Button loading={busy} onClick={async () => { if (await save("/holidays", "POST", { ...hol, kitchen_id: hol.kitchen_id || null }, "Libur ditambahkan")) { setHol(null); refresh(); } }}>Simpan</Button></>}>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-[14px] font-bold">Mulai<input type="date" value={hol.day} onChange={(e) => setHol({ ...hol, day: e.target.value })} className={cn(inputClass, "mt-1 h-11")} /></label>
            <label className="text-[14px] font-bold">Sampai (opsional)<input type="date" value={hol.end_day} onChange={(e) => setHol({ ...hol, end_day: e.target.value })} className={cn(inputClass, "mt-1 h-11")} /></label>
          </div>
          <label className="mt-3 block text-[14px] font-bold">Berlaku untuk<select value={hol.kitchen_id} onChange={(e) => setHol({ ...hol, kitchen_id: e.target.value })} className={cn(inputClass, "mt-1 h-11")}><option value="">Semua dapur</option>{data.kitchens.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
          <label className="mt-3 block text-[14px] font-bold">Keterangan<input value={hol.note} placeholder="Natal / dapur renovasi freezer" onChange={(e) => setHol({ ...hol, note: e.target.value })} className={cn(inputClass, "mt-1 h-11")} /></label>
        </Dialog>
      ) : null}
      {waList ? (
        <Dialog open onClose={() => setWaList(null)} title="Kabari peminta lewat WhatsApp" footer={<Button variant="outline" onClick={() => setWaList(null)}>Selesai</Button>}>
          {waList.length === 0 ? <p>Belum ada peminta dengan akun & nomor WhatsApp. Status sudah ditandai tersedia.</p> : (
            <ul className="divide-y divide-line">{waList.map((w) => (
              <li key={w.phone} className="flex items-center gap-3 py-2.5"><span className="flex-1 text-[14px]">0{w.phone.slice(2, 5)}-xxxx-{w.phone.slice(-4)}</span>
                <WaButton phone={w.phone} text={w.text} editable size="sm" onOpened={(t) => { logWa({ ...w, text: t }); toast({ title: "WA dibuka" }); }}>Buka WA</WaButton></li>
            ))}</ul>
          )}
        </Dialog>
      ) : null}
    </>
  );
}
