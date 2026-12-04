"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Check } from "lucide-react";
import { Button, ConfirmDialog, Dialog, cn, inputClass, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { relativeTime } from "@/lib/time";
import type { Me } from "@/lib/types";

const localPhone = (p: string) => "0" + p.replace(/^62/, "");

function Err({ id, msg }: { id: string; msg?: string }) {
  return msg ? <p id={id} className="mt-1.5 text-sm text-danger">{msg}</p> : null;
}

/** Akun--profil.jpg / Akun-M--profil.jpg */
export function ProfileView({ me }: { me: Me }) {
  const router = useRouter();
  const toast = useToast();
  const id = useId();
  const [v, setV] = useState({
    name: me.name, phone: localPhone(me.phone), email: me.email ?? "",
    refund_bank_name: me.refund_bank_name ?? "", refund_account_no: me.refund_account_no ?? "", refund_account_name: me.refund_account_name ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await api("/me", { method: "PUT", body: v });
      toast({ title: "Perubahan tersimpan" });
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else toast({ tone: "error", title: "Gagal menyimpan", description: err instanceof ApiError ? err.message : "Coba lagi.", action: { label: "Coba lagi", onClick: () => void save(e) } });
    } finally {
      setSaving(false);
    }
  };

  const del = async () => {
    setDeleting(true);
    try {
      await api("/me", { method: "DELETE" });
      router.replace("/");
      router.refresh();
    } catch (err) {
      setDelOpen(false);
      toast({ tone: "error", title: "Akun belum bisa dihapus", description: err instanceof ApiError ? err.message : "Coba lagi." });
    } finally {
      setDeleting(false);
    }
  };

  const f = (k: keyof typeof v) => ({
    value: v[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value }),
  });

  return (
    <div className="space-y-4 px-4 py-4 sm:space-y-5 sm:px-0 sm:py-0">
      <h1 className="font-heading hidden text-[34px] sm:block">Profil</h1>
      <form onSubmit={save} noValidate className="rounded-2xl border border-line bg-white p-5">
        <h2 className="text-[17px] font-bold">Data diri</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-n`} className="mb-1.5 block text-sm font-bold">Nama lengkap</label>
            <input id={`${id}-n`} {...f("name")} autoComplete="name" aria-invalid={!!errors.name} aria-describedby={`${id}-ne`} className={inputClass} />
            <Err id={`${id}-ne`} msg={errors.name} />
          </div>
          <div>
            <label htmlFor={`${id}-p`} className="mb-1.5 block text-sm font-bold">Nomor WhatsApp</label>
            <input id={`${id}-p`} {...f("phone")} inputMode="tel" autoComplete="tel" aria-invalid={!!errors.phone} aria-describedby={`${id}-pe`} className={inputClass} />
            {errors.phone ? <Err id={`${id}-pe`} msg={errors.phone} /> : (
              <p id={`${id}-pe`} className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-success"><Check size={13} aria-hidden />Dipakai untuk notifikasi pesanan</p>
            )}
          </div>
          <div>
            <label htmlFor={`${id}-e`} className="mb-1.5 block text-sm font-bold">Email</label>
            <input id={`${id}-e`} type="email" {...f("email")} autoComplete="email" aria-invalid={!!errors.email} aria-describedby={`${id}-ee`} className={inputClass} />
            <Err id={`${id}-ee`} msg={errors.email} />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-bold">Rekening untuk refund <span className="font-normal text-muted">(opsional)</span></legend>
            <div className="grid grid-cols-[1fr_1.4fr] gap-2">
              <label className="sr-only" htmlFor={`${id}-rb`}>Nama bank</label>
              <input id={`${id}-rb`} {...f("refund_bank_name")} placeholder="Bank" className={inputClass} aria-describedby={`${id}-re`} />
              <label className="sr-only" htmlFor={`${id}-rn`}>Nomor rekening</label>
              <input id={`${id}-rn`} {...f("refund_account_no")} placeholder="No. rekening" inputMode="numeric" className={inputClass} aria-describedby={`${id}-re`} />
              <label className="sr-only" htmlFor={`${id}-ra`}>Atas nama</label>
              <input id={`${id}-ra`} {...f("refund_account_name")} placeholder="a.n." className={cn(inputClass, "col-span-2")} aria-describedby={`${id}-re`} />
            </div>
            <Err id={`${id}-re`} msg={errors.refund} />
          </fieldset>
        </div>
        <Button type="submit" className="mt-5" loading={saving}>Simpan perubahan</Button>
      </form>

      <section className="rounded-2xl border border-line bg-white p-5" aria-labelledby={`${id}-sec`}>
        <h2 id={`${id}-sec`} className="text-[17px] font-bold">Keamanan</h2>
        <div className="mt-3 flex flex-col gap-3 border-b border-line pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold">Kata sandi</p>
            <p className="text-sm text-muted">{me.password_changed_at ? `Terakhir diubah ${relativeTime(me.password_changed_at)}` : "Belum pernah diubah"}</p>
          </div>
          <Button variant="outline" size="sm" className="h-10 self-start" onClick={() => setPwOpen(true)}>Ubah kata sandi</Button>
        </div>
        <div className="flex items-center justify-between gap-3 pt-4">
          <div>
            <p className="font-bold">Hapus akun</p>
            <p className="text-sm text-muted">Riwayat pesanan tetap disimpan untuk keperluan pembukuan.</p>
          </div>
          <button type="button" onClick={() => setDelOpen(true)} className="h-10 shrink-0 rounded-[11px] border border-danger/40 px-4 text-sm font-bold text-danger hover:bg-danger-soft">Hapus akun</button>
        </div>
      </section>

      <PasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} onDone={() => { setPwOpen(false); toast({ title: "Kata sandi diubah" }); router.refresh(); }} />
      <ConfirmDialog open={delOpen} onClose={() => setDelOpen(false)} onConfirm={del} loading={deleting} tone="danger"
        title="Hapus akun?" confirmLabel="Ya, hapus akun" requireCheck="Saya paham akun tidak bisa dikembalikan">
        Data diri, alamat, dan keranjang dihapus. Riwayat pesanan tetap disimpan untuk keperluan pembukuan. Akun hanya bisa dihapus kalau tidak ada pesanan yang masih berjalan.
      </ConfirmDialog>
    </div>
  );
}

function PasswordDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const id = useId();
  const [v, setV] = useState({ current: "", new: "", confirm: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const submit = async () => {
    const e: Record<string, string> = {};
    if (!v.current) e.current = "Isi kata sandi lama.";
    if (v.new.length < 8) e.new = "Kata sandi baru minimal 8 karakter.";
    else if (!v.confirm) e.confirm = "Ulangi kata sandi baru.";
    else if (v.confirm !== v.new) e.confirm = "Kata sandi tidak sama. Ketik ulang dengan teliti.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoading(true);
    try {
      await api("/me/password", { method: "POST", body: { current: v.current, new: v.new } });
      setV({ current: "", new: "", confirm: "" });
      onDone();
    } catch (err) {
      setErrors(err instanceof ApiError && Object.keys(err.fields).length ? err.fields : { new: err instanceof ApiError ? err.message : "Gagal. Coba lagi." });
    } finally {
      setLoading(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Ubah kata sandi"
      footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button onClick={submit} loading={loading}>Simpan</Button></>}>
      <div className="space-y-3">
        <div>
          <label htmlFor={`${id}-c`} className="mb-1.5 block text-sm font-bold">Kata sandi lama</label>
          <input id={`${id}-c`} type="password" autoComplete="current-password" value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })}
            aria-invalid={!!errors.current} aria-describedby={`${id}-ce`} className={inputClass} />
          <Err id={`${id}-ce`} msg={errors.current} />
        </div>
        <div>
          <label htmlFor={`${id}-n`} className="mb-1.5 block text-sm font-bold">Kata sandi baru</label>
          <input id={`${id}-n`} type="password" autoComplete="new-password" placeholder="Minimal 8 karakter" value={v.new} onChange={(e) => setV({ ...v, new: e.target.value })}
            aria-invalid={!!errors.new} aria-describedby={`${id}-nE`} className={inputClass} />
          <Err id={`${id}-nE`} msg={errors.new} />
        </div>
        <div>
          <label htmlFor={`${id}-k`} className="mb-1.5 block text-sm font-bold">Ulangi kata sandi baru</label>
          <input id={`${id}-k`} type="password" autoComplete="new-password" placeholder="Ketik ulang kata sandi baru" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })}
            aria-invalid={!!errors.confirm} aria-describedby={`${id}-kE`} className={inputClass} />
          <Err id={`${id}-kE`} msg={errors.confirm} />
        </div>
      </div>
    </Dialog>
  );
}
