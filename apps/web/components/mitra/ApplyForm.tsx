"use client";

import { useId, useState } from "react";
import { z } from "zod";
import { CheckCircle2 } from "lucide-react";
import { Button, cn, inputClass } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";

const schema = z.object({
  kitchen_name: z.string().trim().min(2, "Isi nama dapur atau usaha."),
  owner_name: z.string().trim().min(2, "Isi nama pemilik."),
  phone: z.string().trim().regex(/^[0-9+\s-]{9,16}$/, "Nomor WhatsApp tidak valid."),
  city_name: z.string().trim().min(2, "Isi kota/kabupaten."),
  area: z.string().trim().min(2, "Isi kecamatan/area dapur."),
  address: z.string().trim().min(10, "Isi alamat dapur lengkap (jalan, nomor, RT/RW) supaya tim bisa survei dan kurir bisa menjemput."),
});

const STATUS = [
  { v: "", l: "Pilih status" },
  { v: "sudah", l: "Sudah punya" },
  { v: "proses", l: "Sedang diurus" },
  { v: "belum", l: "Belum punya" },
];
const FREEZER = [
  { v: "", l: "Pilih" },
  { v: "freezer khusus usaha", l: "Freezer khusus usaha" },
  { v: "freezer rumah tangga", l: "Freezer rumah tangga" },
  { v: "belum ada", l: "Belum ada" },
];

type V = {
  kitchen_name: string; owner_name: string; phone: string; city_name: string; area: string; address: string;
  categories: string[]; product_count: string; capacity: string; freezer: string; pirt_status: string; halal_status: string; sells_on: string; message: string;
};
const EMPTY: V = { kitchen_name: "", owner_name: "", phone: "", city_name: "", area: "", address: "", categories: [], product_count: "", capacity: "", freezer: "", pirt_status: "", halal_status: "", sells_on: "", message: "" };

function Err({ id, msg }: { id: string; msg?: string }) {
  return msg ? <p id={id} className="mt-1.5 text-sm text-danger">{msg}</p> : null;
}

/** Form pengajuan dapur mitra → POST /public/kitchen-applications (masuk ke Admin › Dapur mitra › Pengajuan). */
export function ApplyForm({ categories }: { categories: string[] }) {
  const id = useId();
  const [v, setV] = useState<V>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const set = <K extends keyof V>(k: K, val: V[K]) => setV((p) => ({ ...p, [k]: val }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const r = schema.safeParse(v);
    if (!r.success) {
      const fe: Record<string, string> = {};
      for (const i of r.error.issues) fe[String(i.path[0])] ??= i.message;
      setErrors(fe);
      document.getElementById(`${id}-${Object.keys(fe)[0]}`)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await api<{ message: string }>("/public/kitchen-applications", {
        method: "POST",
        body: { ...v, product_count: Math.max(0, Math.min(1000, parseInt(v.product_count, 10) || 0)) },
      });
      setDone(res.message);
      setV(EMPTY);
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else setFormError(err instanceof ApiError ? err.message : "Pengajuan belum terkirim. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div role="status" className="rounded-[18px] border border-line bg-white p-6 text-center">
        <CheckCircle2 className="mx-auto size-9 text-success" aria-hidden />
        <p className="mt-3 text-lg font-bold">Pengajuan terkirim</p>
        <p className="mx-auto mt-1 max-w-[420px] text-[15px] text-muted">{done}</p>
        <Button variant="outline" className="mt-5" onClick={() => setDone("")}>Kirim pengajuan lain</Button>
      </div>
    );
  }

  const text = (k: keyof V, label: string, opts: { req?: boolean; placeholder?: string; auto?: string; mode?: "tel" | "numeric"; hint?: string } = {}) => (
    <div>
      <label htmlFor={`${id}-${k}`} className="mb-1.5 block text-sm font-bold">
        {label}{opts.req ? null : <span className="font-normal text-muted"> (opsional)</span>}
      </label>
      <input id={`${id}-${k}`} value={v[k] as string} onChange={(e) => set(k, e.target.value as never)} placeholder={opts.placeholder} autoComplete={opts.auto}
        inputMode={opts.mode} aria-invalid={!!errors[k]} aria-describedby={`${id}-${k}-e`} className={cn(inputClass, "h-12")} />
      {opts.hint && !errors[k] ? <p className="mt-1.5 text-xs text-muted">{opts.hint}</p> : null}
      <Err id={`${id}-${k}-e`} msg={errors[k]} />
    </div>
  );
  const select = (k: keyof V, label: string, options: { v: string; l: string }[]) => (
    <div className="min-w-0">
      <label htmlFor={`${id}-${k}`} className="mb-1.5 block text-sm font-bold">{label}<span className="font-normal text-muted"> (opsional)</span></label>
      <select id={`${id}-${k}`} value={v[k] as string} onChange={(e) => set(k, e.target.value as never)} className={cn(inputClass, "h-12 w-full")}>
        {options.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
      </select>
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-5 rounded-[18px] border border-line bg-white p-5 sm:p-7">
      {formError ? <p role="alert" className="rounded-xl bg-[#fdecea] px-4 py-3 text-sm text-danger">{formError}</p> : null}
      <fieldset className="space-y-4">
        <legend className="label-mono mb-3 text-muted">Data usaha</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text("kitchen_name", "Nama dapur / usaha", { req: true, placeholder: "Contoh: Dapur Bu Sari", auto: "organization" })}
          {text("owner_name", "Nama pemilik", { req: true, auto: "name" })}
          {text("phone", "Nomor WhatsApp", { req: true, placeholder: "0812 3456 7890", auto: "tel", mode: "tel", hint: "Tim Frosmart menghubungi lewat nomor ini." })}
          {text("city_name", "Kota / kabupaten", { req: true, placeholder: "Contoh: Bekasi" })}
          {text("area", "Kecamatan / area", { req: true, placeholder: "Contoh: Jatiasih" })}
          {text("address", "Alamat dapur", { req: true, auto: "street-address", placeholder: "Jalan, nomor rumah, RT/RW, kelurahan" })}
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="label-mono mb-3 text-muted">Produk</legend>
        {categories.length ? (
          <div>
            <p className="mb-2 text-sm font-bold">Jenis produk <span className="font-normal text-muted">(boleh lebih dari satu)</span></p>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => {
                const on = v.categories.includes(c);
                return (
                  <label key={c} className={cn("flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-purple",
                    on ? "border-purple bg-purple-soft text-purple-dark" : "border-line bg-white")}>
                    <input type="checkbox" className="size-4 accent-purple" checked={on}
                      onChange={(e) => set("categories", e.target.checked ? [...v.categories, c] : v.categories.filter((x) => x !== c))} />
                    {c}
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text("product_count", "Jumlah jenis produk", { placeholder: "Contoh: 6", mode: "numeric" })}
          {text("capacity", "Kapasitas produksi", { placeholder: "Contoh: 100 pack/minggu" })}
          {select("freezer", "Freezer penyimpanan", FREEZER)}
          {select("pirt_status", "Izin PIRT", STATUS)}
          {select("halal_status", "Sertifikat halal", STATUS)}
          {text("sells_on", "Sudah jualan di mana", { placeholder: "Contoh: WhatsApp, marketplace, toko sendiri" })}
        </div>
        <div>
          <label htmlFor={`${id}-message`} className="mb-1.5 block text-sm font-bold">Ceritakan usahamu <span className="font-normal text-muted">(opsional)</span></label>
          <textarea id={`${id}-message`} value={v.message} onChange={(e) => set("message", e.target.value)} rows={4} maxLength={2000}
            aria-invalid={!!errors.message} aria-describedby={`${id}-message-e`} className={cn(inputClass, "py-3")} placeholder="Produk andalan, sejak kapan berjualan, dan lain-lain." />
          <Err id={`${id}-message-e`} msg={errors.message} />
        </div>
      </fieldset>

      <Button type="submit" size="lg" block className="h-[52px] rounded-xl" loading={busy}>Kirim pengajuan</Button>
      <p className="text-center text-xs text-muted">Data hanya dipakai tim Frosmart untuk menghubungimu soal kemitraan.</p>
    </form>
  );
}
