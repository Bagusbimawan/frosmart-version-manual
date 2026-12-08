"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Button, Chip, ConfirmDialog, cn, inputClass, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { Address, City } from "@/lib/types";

const maskPhone = (p: string) => { const l = "0" + p.replace(/^62/, ""); return l.length >= 8 ? `${l.slice(0, 4)}-xxxx-${l.slice(-4)}` : l; };

interface Form { label: string; recipient: string; phone: string; city_id: number | ""; postal_code: string; district: string; address: string; courier_note: string }
const empty: Form = { label: "", recipient: "", phone: "", city_id: "", postal_code: "", district: "", address: "", courier_note: "" };

const norm = (s: string) => s.toLowerCase().replace(/^(kab\.|kota) /, "");

/** Pilih kota/kabupaten se-Indonesia: kolom cari + select berkelompok (kota terjangkau di atas, sisanya per provinsi). */
function CityPicker({ id, cities, value, onChange, invalid }: {
  id: string; cities: City[]; value: number | ""; onChange: (v: number | "") => void; invalid: Record<string, unknown>;
}) {
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const match = (c: City) => !term || c.id === value || norm(c.name).includes(term) || c.name.toLowerCase().includes(term) || c.province.toLowerCase().includes(term);
  const shown = cities.filter(match);
  const served = shown.filter((c) => c.in_service_area && c.active);
  const groups = new Map<string, City[]>();
  for (const c of shown) {
    if (c.in_service_area && c.active) continue;
    const k = c.province || "Lainnya";
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const provinces = [...groups.keys()].sort((a, b) => (a === "Lainnya" ? 1 : b === "Lainnya" ? -1 : a.localeCompare(b, "id")));
  const count = shown.length;
  return (
    <div className="space-y-2">
      <label htmlFor={`${id}-q`} className="sr-only">Cari kota atau kabupaten</label>
      <input id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kota/kabupaten, mis. Surabaya"
        aria-describedby={`${id}-qn`} className={inputClass} />
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value) || "")} className={inputClass} {...invalid}>
        <option value="">{term ? `Pilih dari ${count} hasil` : "Pilih kota/kabupaten"}</option>
        {served.length ? (
          <optgroup label="Sudah terjangkau pengiriman">
            {served.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </optgroup>
        ) : null}
        {provinces.map((p) => (
          <optgroup key={p} label={p}>
            {groups.get(p)!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </optgroup>
        ))}
      </select>
      <p id={`${id}-qn`} className="sr-only" aria-live="polite">{term ? `${count} kota cocok` : ""}</p>
    </div>
  );
}

/** Akun--alamat.jpg / Akun-M--alamat.jpg */
export function AddressBook({ addresses, cities, next }: { addresses: Address[]; cities: City[]; next?: string }) {
  const router = useRouter();
  const toast = useToast();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [v, setV] = useState<Form>(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const city = cities.find((c) => c.id === v.city_id);
  const outside = city && (!city.in_service_area || !city.active);

  const startEdit = (a: Address) => {
    setEditing(a.id);
    setErrors({});
    setV({ label: a.label, recipient: a.recipient, phone: "0" + a.phone.replace(/^62/, ""), city_id: a.city_id, postal_code: a.postal_code,
      district: a.district, address: a.address, courier_note: a.courier_note });
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const reset = () => { setEditing(null); setV(empty); setErrors({}); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const body = { ...v, city_id: Number(v.city_id) || 0 };
      const r = await api<{ warning: { message: string } | null }>(editing ? `/me/addresses/${editing}` : "/me/addresses", { method: editing ? "PUT" : "POST", body });
      toast({ title: editing ? "Alamat diperbarui" : "Alamat tersimpan", description: r.warning?.message });
      reset();
      // Datang dari checkout: kembali ke sana setelah alamat tersimpan.
      if (next) router.push(next);
      else router.refresh();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else toast({ tone: "error", title: "Gagal menyimpan alamat", description: err instanceof ApiError ? err.message : "Coba lagi." });
    } finally {
      setSaving(false);
    }
  };

  const act = async (path: string, method: string, ok: string) => {
    try {
      await api(path, { method });
      toast({ title: ok });
      router.refresh();
    } catch (err) {
      toast({ tone: "error", title: "Gagal", description: err instanceof ApiError ? err.message : "Coba lagi." });
    }
  };

  const fe = (k: string) => ({ "aria-invalid": !!errors[k], "aria-describedby": `${id}-${k}-e` });
  const Err = ({ k }: { k: string }) => (errors[k] ? <p id={`${id}-${k}-e`} className="mt-1.5 text-sm text-danger">{errors[k]}</p> : null);

  return (
    <div className="space-y-4 px-4 py-4 sm:space-y-5 sm:px-0 sm:py-0">
      <h1 className="font-heading hidden text-[34px] sm:block">Buku alamat</h1>
      {addresses.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {addresses.map((a) => (
            <li key={a.id} className={cn("rounded-2xl border bg-white p-4", a.is_default ? "border-2 border-purple" : "border-line")}>
              <div className="flex items-center gap-2">
                <p className="font-bold">{a.label}</p>
                {a.is_default ? <Chip tone="purple" className="px-2 py-0.5">Utama</Chip> : null}
                {!a.in_service_area || !a.city_active ? <Chip tone="warn" className="px-2 py-0.5">Belum terjangkau</Chip> : null}
                <div className="ml-auto flex gap-3 text-sm font-bold text-purple">
                  <button type="button" onClick={() => startEdit(a)} className="hover:underline">Ubah</button>
                  {!a.is_default ? <button type="button" onClick={() => act(`/me/addresses/${a.id}/default`, "POST", "Alamat utama diganti")} className="underline">Jadikan utama</button> : null}
                </div>
              </div>
              <p className="mt-1 text-[15px]">{a.recipient} · {maskPhone(a.phone)}</p>
              <p className="text-[15px] leading-relaxed">{a.address}, {a.city} {a.postal_code}</p>
              {a.courier_note ? <p className="mt-1 text-[13px] text-muted">Catatan kurir: {a.courier_note}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}

      <form ref={formRef} onSubmit={save} noValidate className="scroll-mt-20 rounded-2xl border border-line bg-white p-5">
        <h2 className="text-[17px] font-bold">{editing ? "Ubah alamat" : "Tambah alamat"}</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-l`} className="mb-1.5 block text-sm font-bold">Label</label>
            <input id={`${id}-l`} value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="Rumah, kantor, kos…" className={inputClass} {...fe("label")} />
            <Err k="label" />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-bold">Nama &amp; HP penerima</legend>
            <div className="grid grid-cols-[1.2fr_1fr] gap-2">
              <label className="sr-only" htmlFor={`${id}-r`}>Nama penerima</label>
              <input id={`${id}-r`} value={v.recipient} onChange={(e) => setV({ ...v, recipient: e.target.value })} placeholder="Nama" autoComplete="name" className={inputClass} {...fe("recipient")} />
              <label className="sr-only" htmlFor={`${id}-ph`}>HP penerima</label>
              <input id={`${id}-ph`} value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} placeholder="08xx" inputMode="tel" autoComplete="tel" className={inputClass} {...fe("phone")} />
            </div>
            <Err k="recipient" /><Err k="phone" />
          </fieldset>
          <div>
            <label htmlFor={`${id}-c`} className="mb-1.5 block text-sm font-bold">Kota / kabupaten</label>
            <CityPicker id={`${id}-c`} cities={cities} value={v.city_id} onChange={(c) => setV({ ...v, city_id: c })} invalid={fe("city_id")} />
            <Err k="city_id" />
          </div>
          <div>
            <label htmlFor={`${id}-pc`} className="mb-1.5 block text-sm font-bold">Kode pos</label>
            <input id={`${id}-pc`} value={v.postal_code} onChange={(e) => setV({ ...v, postal_code: e.target.value.replace(/\D/g, "").slice(0, 5) })} inputMode="numeric" autoComplete="postal-code" className={inputClass} {...fe("postal_code")} />
            <Err k="postal_code" />
          </div>
          {outside ? (
            <div role="alert" className="flex gap-2.5 rounded-xl border border-[#f3c9a8] bg-warn-soft px-4 py-3 text-sm text-warn sm:col-span-2">
              <span className="font-bold" aria-hidden>!</span>
              <p><b>{city.name.replace(/^(Kab\.|Kota) /, "")} belum terjangkau.</b> Pengiriman berpendingin ke kota ini belum tersedia, jadi alamat ini belum bisa dipakai checkout. Alamat tetap bisa disimpan dan otomatis bisa dipakai begitu area kirim Frosmart menjangkaunya.</p>
            </div>
          ) : null}
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-a`} className="mb-1.5 block text-sm font-bold">Alamat lengkap</label>
            <textarea id={`${id}-a`} rows={2} value={v.address} onChange={(e) => setV({ ...v, address: e.target.value })} placeholder="Jalan, nomor, RT/RW, kelurahan, kecamatan"
              autoComplete="street-address" className={cn(inputClass, "h-auto py-2.5")} {...fe("address")} />
            <Err k="address" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={`${id}-n`} className="mb-1.5 block text-sm font-bold">Catatan untuk kurir</label>
            <input id={`${id}-n`} value={v.courier_note} onChange={(e) => setV({ ...v, courier_note: e.target.value })} placeholder="Patokan, jam terima, titip ke siapa" className={inputClass} {...fe("courier_note")} />
            <Err k="courier_note" />
          </div>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button type="submit" loading={saving}>Simpan alamat</Button>
          <Button type="button" variant="outline" onClick={reset}>Batal</Button>
          {editing ? <button type="button" onClick={() => setConfirmDelete(true)} className="ml-auto text-sm font-bold text-danger hover:underline">Hapus alamat</button> : null}
        </div>
      </form>
      <ConfirmDialog open={confirmDelete} onClose={() => setConfirmDelete(false)} tone="danger" title="Hapus alamat ini?" confirmLabel="Hapus"
        onConfirm={async () => { setConfirmDelete(false); if (editing) { await act(`/me/addresses/${editing}`, "DELETE", "Alamat dihapus"); reset(); } }}>
        Alamat yang sudah dipakai di pesanan tetap tercatat di pesanan tersebut.
      </ConfirmDialog>
    </div>
  );
}
