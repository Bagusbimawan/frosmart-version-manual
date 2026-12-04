"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { Button, Chip, Dialog, UploadError, WaButton, cn, inputClass, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import type { AdminOrder, ShipmentView, WaDraft } from "@/lib/types";
import { parseTemp, tempInput, uploadAdmin } from "@/lib/upload";
import { logWa } from "./wa";

type Status = "dikemas" | "dikirim" | "diterima" | "bermasalah";
const STATUSES: [Status, string, string][] = [["dikemas", "Dikemas", "Dikemas"], ["dikirim", "Dikirim", "Dikirim"], ["diterima", "Diterima", "Diterima"], ["bermasalah", "Bermasalah", "Masalah"]];
const PHOTOS = [["dapur_segel", "Penjual · tersegel", "Paket"], ["di_box", "Kurir · di box", "Di box"], ["serah", "Saat diserahkan", "Serah"], ["diterima", "Diterima pembeli", "Diterima"]] as const;
type Kind = (typeof PHOTOS)[number][0];

const sel = cn(inputClass, "h-12");

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000);
  return d.toISOString().slice(0, 16);
}
function fromLocalInput(v: string) {
  return v ? new Date(`${v}:00+07:00`).toISOString() : null;
}
const digits = (s: string) => s.replace(/\D/g, "");
const dotted = (s: string) => digits(s).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Form kiriman (Admin-Pesanan.jpg kanan & Admin-M-Pesanan--update.jpg). */
export function ShipmentForm({ d, s, mobile, onSaved }: { d: AdminOrder; s: ShipmentView; mobile?: boolean; onSaved?: () => void }) {
  const id = useId();
  const toast = useToast();
  const qc = useQueryClient();
  const t = (stage: string) => s.temps.find((x) => x.stage === stage);
  const initial = () => ({
    status: (["dikemas", "dikirim", "diterima", "bermasalah"].includes(s.status) ? s.status : "") as Status | "",
    method: s.method, tracking_no: s.tracking_no ?? "", courier_name: s.courier_name ?? "",
    courier_phone: s.courier_phone ? "0" + s.courier_phone.replace(/^62/, "") : "",
    pickup_at: toLocalInput(s.pickup_at), cost: s.courier_cost_actual != null ? dotted(String(s.courier_cost_actual)) : "",
    temps: { jemput: tempInput(t("jemput")?.temp_c), perjalanan: tempInput(t("perjalanan")?.temp_c), tiba: tempInput(t("tiba")?.temp_c) } as Record<string, string>,
    photos: Object.fromEntries(s.photos.map((p) => [p.kind, { id: p.upload_id, url: p.url }])) as Partial<Record<Kind, { id: string | null; url: string }>>,
    note: s.internal_note ?? "",
  });
  const [v, setV] = useState(initial);
  const [version, setVersion] = useState(s.version);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [uploadErr, setUploadErr] = useState<{ name: string; reason: string; kind: Kind } | null>(null);
  const [busyKind, setBusyKind] = useState<Kind | null>(null);
  const [sendWa, setSendWa] = useState(true);
  const [waAfter, setWaAfter] = useState<WaDraft | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pickKind = useRef<Kind>("dapur_segel");
  useEffect(() => { setV(initial()); setVersion(s.version); setErrors({}); setConflict(false); }, [s.id, s.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const editable = !["selesai", "dibatalkan"].includes(s.status) && d.order.payment_status === "dibayar";
  const target: Status = v.status || "dikemas";
  const wa = waAfter ?? d.wa_shipped[String(s.seq)] ?? null;

  const pick = (k: Kind) => { pickKind.current = k; fileRef.current?.click(); };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const kind = pickKind.current;
    setUploadErr(null);
    setBusyKind(kind);
    try {
      const u = await uploadAdmin(f, "shipment_photo");
      setV((x) => ({ ...x, photos: { ...x.photos, [kind]: { id: u.upload_id, url: u.previewUrl } } }));
    } catch (e) {
      setUploadErr({ name: f.name, reason: e instanceof ApiError ? e.message : "Unggahan gagal.", kind });
    } finally {
      setBusyKind(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async () => {
    const e: Record<string, string> = {};
    const temps: Record<string, number | null> = {};
    for (const st of ["jemput", "perjalanan", "tiba"]) {
      const n = parseTemp(v.temps[st] ?? "");
      if (Number.isNaN(n)) e[`temp_${st}`] = "Tulis suhu seperti −19,2";
      temps[st] = Number.isNaN(n) ? null : n;
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const photos: Record<string, string | null> = {};
      for (const [k] of PHOTOS) {
        const now = v.photos[k]?.id ?? null;
        const before = s.photos.find((p) => p.kind === k)?.upload_id ?? null;
        if (now !== before) photos[k] = now;
      }
      const r = await api<{ version: number; status: string; wa?: WaDraft }>(`/orders/${d.order.order_no}/shipments/${s.seq}`, {
        method: "PATCH",
        body: {
          version, status: target, method: v.method, tracking_no: v.tracking_no, courier_name: v.courier_name, courier_phone: v.courier_phone,
          pickup_at: fromLocalInput(v.pickup_at), courier_cost_actual: v.cost ? Number(digits(v.cost)) : null, temps, photos, internal_note: v.note,
        },
      });
      setVersion(r.version);
      if (r.wa) setWaAfter(r.wa);
      toast({ title: `Kiriman ${s.seq} disimpan`, description: `Status: ${STATUSES.find((x) => x[0] === r.status)?.[1] ?? r.status}.` });
      if (mobile && sendWa && r.wa && r.status === "dikirim") setWaAfter(r.wa);
      await qc.invalidateQueries({ queryKey: ["order", d.order.order_no] });
      void qc.invalidateQueries({ queryKey: ["ships"] });
      void qc.invalidateQueries({ queryKey: ["badges"] });
      onSaved?.();
    } catch (err) {
      if (err instanceof ApiError && err.code === "edit_conflict") setConflict(true);
      else if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else toast({ tone: "error", title: "Gagal menyimpan kiriman", description: err instanceof ApiError && err.status ? err.message : "Koneksi terputus. Isian disimpan di perangkat ini — tidak ada yang hilang.", action: { label: "Coba lagi", onClick: () => void save() } });
    } finally {
      setSaving(false);
    }
  };

  const fe = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${id}-${k}-e` : undefined });
  const Err = ({ k }: { k: string }) => (errors[k] ? <p id={`${id}-${k}-e`} className="mt-1.5 text-[13px] text-danger">{errors[k]}</p> : null);
  const jemput = parseTemp(v.temps.jemput ?? "");

  const statusTabs = (
    <div role="radiogroup" aria-label="Status kiriman" className={cn("grid grid-cols-4 gap-2", mobile && "gap-1 rounded-xl bg-[#ebe8f0] p-1")}>
      {STATUSES.map(([k, label, short], i) => {
        // Tahap sebelum status terpilih ditandai lembut (Dikemas → Dikirim → Diterima).
        const idx = STATUSES.findIndex((x) => x[0] === v.status);
        const on = v.status !== "bermasalah" && idx > i && k !== "bermasalah";
        const current = v.status === k;
        return (
          <button key={k} type="button" role="radio" aria-checked={current} disabled={!editable} onClick={() => setV({ ...v, status: k })}
            className={cn("h-10 rounded-[10px] text-[15px] font-bold disabled:opacity-60",
              mobile ? (current ? "bg-white text-purple shadow-sm" : "text-ink/70") :
                current ? "bg-purple text-white" : on ? "bg-purple-soft text-purple" : "border border-line bg-white text-ink/80")}>
            {mobile ? short : label}
          </button>
        );
      })}
    </div>
  );

  const photoSlots = (
    <div className={cn("grid gap-3", mobile ? "grid-cols-3" : "grid-cols-4")}>
      {PHOTOS.filter((_, i) => !mobile || i < 3).map(([k, label, short]) => {
        const ph = v.photos[k];
        return (
          <div key={k}>
            {ph?.id ? (
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element -- presigned / blob */}
                <img src={ph.url} alt={label} className="aspect-[16/10] w-full rounded-xl object-cover" />
                {editable ? <button type="button" aria-label={`Hapus foto ${label}`} onClick={() => setV({ ...v, photos: { ...v.photos, [k]: { id: null, url: "" } } })}
                  className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-ink/70 text-white"><X size={13} /></button> : null}
                <p className="mt-1 text-[12px] text-muted">{mobile ? short : label}</p>
              </div>
            ) : (
              <button type="button" disabled={!editable || busyKind !== null} onClick={() => pick(k)}
                className="grid aspect-[16/10] w-full place-items-center rounded-xl border border-dashed border-[#c9c4d2] text-center text-[13px] text-muted hover:border-purple disabled:opacity-60">
                <span>{busyKind === k ? "Mengunggah…" : <><b className="block text-purple">+ {mobile ? "Ambil foto" : "Unggah"}</b>{mobile ? "" : label.split(" · ").at(-1)?.replace(/^./, (c) => c.toUpperCase())}</>}</span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  const tempBox = (stage: "jemput" | "perjalanan" | "tiba", label: string) => {
    const at = t(stage)?.at;
    const val = parseTemp(v.temps[stage] ?? "");
    const hot = typeof val === "number" && !Number.isNaN(val) && val > -15;
    return (
      <div className={cn("rounded-2xl border p-3", stage === "tiba" && !v.temps.tiba ? "border-dashed border-[#cfcbd8]" : "border-line")}>
        <label htmlFor={`${id}-t-${stage}`} className="label-mono text-muted">{label}{at ? ` · ${timeWIB(at)}` : ""}</label>
        <div className="mt-2 flex items-center gap-2">
          <input id={`${id}-t-${stage}`} inputMode="decimal" placeholder="—" value={v.temps[stage] ?? ""} disabled={!editable} {...fe(`temp_${stage}`)}
            onChange={(e) => setV({ ...v, temps: { ...v.temps, [stage]: e.target.value } })}
            className={cn(inputClass, "num h-12 text-[19px] font-semibold", hot && "border-danger text-danger")} />
          <span className="font-bold">°C</span>
        </div>
        <Err k={`temp_${stage}`} />
      </div>
    );
  };

  const header = mobile ? null : (
    <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
      <h2 className="text-[18px] font-bold">Kiriman {s.seq}/{d.shipments.length} · {s.kitchen_name}</h2>
      <Chip tone={d.order.payment_status === "dibayar" ? "success" : "neutral"}>{d.order.payment_status === "dibayar" ? "Pembayaran diterima" : "Belum dibayar"}</Chip>
    </header>
  );

  const fileInput = <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => onFile(e.target.files?.[0])} />;
  const conflictBox = conflict ? (
    <div role="alert" className="rounded-xl bg-warn-soft px-4 py-3 text-[14px] text-warn">
      <span className="label-mono mr-2">Perhatian</span><b>Kiriman ini baru saja diubah admin lain.</b> Perubahanmu bisa menimpa isian mereka. Muat ulang untuk melihat versi terbaru.
      <span className="mt-2 flex gap-2">
        <Button size="sm" variant="outline" onClick={() => qc.invalidateQueries({ queryKey: ["order", d.order.order_no] })}>Muat ulang</Button>
      </span>
    </div>
  ) : null;
  const uploadErrBox = uploadErr ? <UploadError fileName={uploadErr.name} reason={uploadErr.reason} hint="Gunakan JPG/PNG. Kamera HP: pilih “Paling kompatibel”." onPickAgain={() => pick(uploadErr.kind)} /> : null;

  if (mobile) {
    return (
      <>
        {fileInput}
        <div className="space-y-4 px-4 py-4 pb-28">
          <div className="flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-bold">{s.kitchen_name} → {d.buyer.name.split(" ")[0]} {d.buyer.name.split(" ")[1]?.[0] ?? ""}{d.buyer.name.includes(" ") ? "." : ""}</p>
              <p className="truncate text-[14px] text-muted">{d.address.address}, {d.address.city}</p>
            </div>
            <WaButton phone={d.buyer.phone} text={d.wa_update.text} editable recipientName={d.buyer.name} variant="outline" size="sm"
              className="h-auto border-0 bg-transparent p-1 font-bold text-purple [&>svg]:hidden" onOpened={(txt) => logWa({ ...d.wa_update, text: txt })}>WA</WaButton>
          </div>
          {conflictBox}
          {statusTabs}
          <div>
            <label htmlFor={`${id}-r`} className="mb-1.5 block text-[15px] font-bold">No. resi / kode booking</label>
            <input id={`${id}-r`} value={v.tracking_no} disabled={!editable} onChange={(e) => setV({ ...v, tracking_no: e.target.value })} placeholder="Tempel dari aplikasi mitra logistik" className={cn(inputClass, "h-12 font-mono")} {...fe("tracking_no")} />
            <Err k="tracking_no" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><label htmlFor={`${id}-cn`} className="mb-1.5 block text-[15px] font-bold">Nama kurir</label>
              <input id={`${id}-cn`} value={v.courier_name} disabled={!editable} onChange={(e) => setV({ ...v, courier_name: e.target.value })} className={cn(inputClass, "h-12")} {...fe("courier_name")} /><Err k="courier_name" /></div>
            <div><label htmlFor={`${id}-cp`} className="mb-1.5 block text-[15px] font-bold">HP kurir</label>
              <input id={`${id}-cp`} value={v.courier_phone} disabled={!editable} inputMode="tel" onChange={(e) => setV({ ...v, courier_phone: e.target.value })} className={cn(inputClass, "h-12")} {...fe("courier_phone")} /><Err k="courier_phone" /></div>
          </div>
          <div>
            <label htmlFor={`${id}-t-jemput`} className="mb-1.5 block text-[15px] font-bold">Suhu saat jemput</label>
            <div className="flex items-center gap-3">
              <input id={`${id}-t-jemput`} inputMode="decimal" value={v.temps.jemput ?? ""} disabled={!editable} onChange={(e) => setV({ ...v, temps: { ...v.temps, jemput: e.target.value } })}
                className={cn(inputClass.replace("w-full ", ""), "num h-16 w-[140px] text-center text-[24px] font-semibold", typeof jemput === "number" && jemput > -15 && "border-danger text-danger")} {...fe("temp_jemput")} />
              <span className="text-[19px] font-bold">°C</span>
              {typeof jemput === "number" && !Number.isNaN(jemput) ? (
                jemput <= -15 ? <span className="flex items-center gap-1 text-[14px] font-semibold text-success"><Check size={14} aria-hidden />aman (≤ −15 °C)</span>
                  : <span className="text-[14px] font-semibold text-danger">di atas −15 °C</span>
              ) : null}
            </div>
            <Err k="temp_jemput" />
          </div>
          <div><p className="mb-1.5 text-[15px] font-bold">Foto serah terima</p>{photoSlots}</div>
          {uploadErrBox}
          <div>
            <label htmlFor={`${id}-cost`} className="mb-1.5 block text-[15px] font-bold">Biaya kurir aktual</label>
            <input id={`${id}-cost`} inputMode="numeric" value={v.cost} disabled={!editable} onChange={(e) => setV({ ...v, cost: dotted(e.target.value) })} className={cn(inputClass, "h-12")} />
            <p className="mt-1.5 text-[13px] text-muted">Untuk rekap selisih ongkir.</p>
          </div>
          <label className="flex items-center gap-2.5 text-[15px]">
            <input type="checkbox" checked={sendWa} onChange={(e) => setSendWa(e.target.checked)} className="size-5 accent-purple" />
            Kirim info resi ke pembeli lewat WA
          </label>
        </div>
        {editable ? (
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <Button block size="lg" className="h-[52px] rounded-xl" loading={saving} onClick={save}>Simpan &amp; tandai {STATUSES.find((x) => x[0] === target)?.[1]}</Button>
          </div>
        ) : null}
        <Dialog open={!!waAfter && sendWa && mobile} onClose={() => setWaAfter(null)} title="Kirim info resi ke pembeli?"
          footer={<><Button variant="outline" onClick={() => setWaAfter(null)}>Nanti</Button>
            <Button variant="wa" onClick={() => { if (waAfter) { window.open(`https://wa.me/${waAfter.phone}?text=${encodeURIComponent(waAfter.text)}`, "_blank", "noopener"); logWa(waAfter); } setWaAfter(null); toast({ title: "WA dibuka" }); }}>Buka WhatsApp</Button></>}>
          <p className="whitespace-pre-line rounded-xl bg-bg p-3 text-[14px]">{waAfter?.text}</p>
        </Dialog>
      </>
    );
  }

  return (
    <section className="rounded-[18px] border border-line bg-white" aria-label={`Form kiriman ${s.seq}`}>
      {fileInput}
      {header}
      <div className="@container space-y-5 px-5 py-5">
        {conflictBox}
        {!editable ? <p className="rounded-xl bg-bg px-4 py-3 text-[14px] text-muted">Kiriman ini {s.status === "selesai" ? "sudah selesai" : s.status === "dibatalkan" ? "dibatalkan" : "belum bisa diatur (pembayaran belum diterima)"}. Data hanya bisa dilihat.</p> : null}
        <div><p className="mb-2 text-[15px] font-bold">Status kiriman</p>{statusTabs}</div>
        <div className="grid grid-cols-1 gap-4 @lg:grid-cols-2 @3xl:grid-cols-3">
          <div><label htmlFor={`${id}-m`} className="mb-1.5 block text-[15px] font-bold">Jenis pengiriman</label>
            <select id={`${id}-m`} value={v.method} disabled={!editable} onChange={(e) => setV({ ...v, method: e.target.value })} className={sel}>
              <option value="mitra_logistik">Mitra logistik berpendingin</option>
              <option value="antar_dapur">Diantar langsung oleh dapur</option>
            </select></div>
          <div><label htmlFor={`${id}-r`} className="mb-1.5 block text-[15px] font-bold">No. resi / kode booking</label>
            <input id={`${id}-r`} value={v.tracking_no} disabled={!editable} onChange={(e) => setV({ ...v, tracking_no: e.target.value })} placeholder="Isi dari aplikasi mitra logistik" className={cn(sel, "font-mono")} {...fe("tracking_no")} /><Err k="tracking_no" /></div>
          <div><label htmlFor={`${id}-cn`} className="mb-1.5 block text-[15px] font-bold">Nama kurir</label>
            <input id={`${id}-cn`} value={v.courier_name} disabled={!editable} onChange={(e) => setV({ ...v, courier_name: e.target.value })} className={sel} {...fe("courier_name")} /><Err k="courier_name" /></div>
          <div><label htmlFor={`${id}-cp`} className="mb-1.5 block text-[15px] font-bold">No. HP kurir</label>
            <input id={`${id}-cp`} value={v.courier_phone} inputMode="tel" disabled={!editable} onChange={(e) => setV({ ...v, courier_phone: e.target.value })} className={sel} {...fe("courier_phone")} /><Err k="courier_phone" /></div>
          <div><label htmlFor={`${id}-p`} className="mb-1.5 block text-[15px] font-bold">Jadwal jemput</label>
            <input id={`${id}-p`} type="datetime-local" value={v.pickup_at} disabled={!editable} onChange={(e) => setV({ ...v, pickup_at: e.target.value })} className={sel} />
            {!v.pickup_at && s.slot_time ? <p className="mt-1.5 text-[13px] text-muted">Jadwal dapur hari ini: {s.slot_time}</p> : null}</div>
          <div><label htmlFor={`${id}-cost`} className="mb-1.5 block text-[15px] font-bold">Biaya kurir aktual <span className="font-normal text-muted">(internal)</span></label>
            <input id={`${id}-cost`} inputMode="numeric" value={v.cost ? `Rp${v.cost}` : ""} placeholder="Rp" disabled={!editable} onChange={(e) => setV({ ...v, cost: dotted(e.target.value) })} className={sel} {...fe("courier_cost_actual")} /><Err k="courier_cost_actual" /></div>
        </div>
        <div>
          <p className="mb-2 text-[15px] font-bold">Catatan suhu</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">{tempBox("jemput", "Pickup")}{tempBox("perjalanan", "Perjalanan")}{tempBox("tiba", "Diterima")}</div>
          <p className="mt-2 text-[13px] text-muted">Suhu di atas −15 °C ditandai merah dan muncul di dashboard.</p>
        </div>
        <div>
          <p className="mb-2 text-[15px] font-bold">Foto serah terima</p>
          {photoSlots}
          <p className="mt-2 text-[13px] text-muted">Foto bisa diterima dari dapur atau kurir lewat WhatsApp, lalu diunggah di sini.</p>
          {uploadErrBox ? <div className="mt-3">{uploadErrBox}</div> : null}
        </div>
        <div>
          <label htmlFor={`${id}-n`} className="mb-1.5 block text-[15px] font-bold">Catatan internal</label>
          <textarea id={`${id}-n`} rows={2} value={v.note} disabled={!editable} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="Hanya terlihat oleh admin" className={cn(inputClass, "h-auto py-2.5")} />
        </div>
        {editable ? (
          <div className="flex flex-wrap gap-3 border-t border-line pt-5">
            <Button size="lg" className="h-[50px] rounded-xl px-6" loading={saving} onClick={save}>Simpan &amp; tandai {STATUSES.find((x) => x[0] === target)?.[1]}</Button>
            {wa ? (
              <WaButton phone={wa.phone} text={wa.text} editable recipientName={d.buyer.name} variant="outline" size="lg" className="h-[50px] rounded-xl border-line"
                onOpened={(txt) => { logWa({ ...wa, text: txt }); toast({ title: "WA dibuka", description: `Info resi untuk ${d.buyer.name}.` }); }}>
                Kirim info resi ke pembeli (WA)
              </WaButton>
            ) : <Button size="lg" variant="outline" className="h-[50px] rounded-xl border-line" disabled title="Simpan sebagai Dikirim dulu">Kirim info resi ke pembeli (WA)</Button>}
          </div>
        ) : null}
      </div>
    </section>
  );
}
