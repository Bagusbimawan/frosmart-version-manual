"use client";

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ConfirmDialog, CopyButton, Dialog, WaButton, cn, inputClass, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import { logWa } from "./wa";

interface Member { id: string; name: string; phone: string; email: string | null; status: string; must_change_password: boolean; locked: boolean; last_login_at: string | null }
interface Credentials { name: string; phone: string; temp_password?: string; login_url: string; login_id: string; linked_existing?: boolean }

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${timeWIB(iso)}`; };
const local = (p: string) => "0" + p.replace(/^62/, "");

function waText(kitchen: string, c: Credentials) {
  if (!c.temp_password) {
    return `Halo ${c.name}, akun portal penjual ${kitchen} di Frosmart sudah aktif.\n\nMasuk di: ${c.login_url}\nNomor WA: ${local(c.login_id)}\nKata sandi: pakai kata sandi akun Frosmart yang sudah kamu punya.\n\nDi portal kamu bisa melihat pesanan, menandai siap dijemput, mengelola produk & stok, dan melihat pencairan.`;
  }
  return `Halo ${c.name}, ini akun portal penjual ${kitchen} di Frosmart.\n\nMasuk di: ${c.login_url}\nNomor WA: ${local(c.login_id)}\nSandi sementara: ${c.temp_password}\n\nSaat pertama masuk kamu diminta membuat kata sandi sendiri. Jangan bagikan sandi ke siapa pun.`;
}

/** Sandi sementara hanya tampil sekali, lalu dikirim admin lewat WA. */
function CredentialsDialog({ kitchenId, kitchen, c, onClose }: { kitchenId: string; kitchen: string; c: Credentials | null; onClose: () => void }) {
  const toast = useToast();
  if (!c) return null;
  return (
    <Dialog open onClose={onClose} title={c.temp_password ? "Kirim akun ke dapur" : "Akun penjual ditautkan"}
      footer={<Button variant="outline" onClick={onClose}>Selesai</Button>}>
      <div className="space-y-3 text-[15px]">
        {c.linked_existing
          ? <p>Nomor ini sudah punya akun Frosmart. Akun itu sekarang juga bisa masuk ke portal penjual <b>{kitchen}</b> memakai kata sandinya sendiri.</p>
          : <p>Sandi sementara <b>hanya tampil sekali</b>. Kirim ke dapur lewat WA. Saat pertama masuk, dapur wajib membuat kata sandi sendiri.</p>}
        <dl className="rounded-xl bg-bg p-3 text-sm">
          <div className="flex justify-between gap-3 py-1"><dt className="text-muted">Alamat masuk</dt><dd className="font-mono [overflow-wrap:anywhere]">{c.login_url}</dd></div>
          <div className="flex justify-between gap-3 py-1"><dt className="text-muted">Nomor WA</dt><dd className="font-mono">{local(c.login_id)}</dd></div>
          {c.temp_password ? (
            <div className="flex items-center justify-between gap-3 py-1"><dt className="text-muted">Sandi sementara</dt>
              <dd className="flex items-center gap-2"><span className="font-mono text-base font-semibold">{c.temp_password}</span><CopyButton value={c.temp_password} compact /></dd></div>
          ) : null}
        </dl>
        <WaButton phone={c.phone} text={waText(kitchen, c)} editable block recipientName={c.name}
          onOpened={(t) => { logWa({ template_key: "akun_penjual", phone: c.phone, text: t.replace(c.temp_password ?? "\u0000", "[sandi sementara]"), entity: "kitchen", entity_id: kitchenId }); toast({ title: "WA dibuka" }); }}>
          Kirim lewat WhatsApp
        </WaButton>
      </div>
    </Dialog>
  );
}

function NewMember({ kitchenId, picName, picPhone, onCreated, onClose }: { kitchenId: string; picName: string; picPhone: string; onCreated: (c: Credentials) => void; onClose: () => void }) {
  const id = useId();
  const [v, setV] = useState({ name: picName, phone: local(picPhone), email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await api<{ temp_password?: string; login_url: string; login_id: string; linked_existing: boolean; member: Member }>(`/kitchens/${kitchenId}/members`, { method: "POST", body: v });
      onCreated({ name: r.member.name, phone: r.member.phone, temp_password: r.temp_password, login_url: r.login_url, login_id: r.login_id, linked_existing: r.linked_existing });
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else setErrors({ form: err instanceof ApiError ? err.message : "Gagal membuat akun." });
    } finally {
      setBusy(false);
    }
  };
  const f = (k: "name" | "phone" | "email", label: string, extra: object = {}) => (
    <div>
      <label htmlFor={`${id}-${k}`} className="mb-1 block text-[14px] font-bold">{label}</label>
      <input id={`${id}-${k}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} aria-invalid={!!errors[k]} className={cn(inputClass, "h-11")} {...extra} />
      {errors[k] ? <p className="mt-1 text-[13px] text-danger">{errors[k]}</p> : null}
    </div>
  );
  return (
    <Dialog open onClose={onClose} title="Buat akun penjual"
      footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button type="submit" form={`${id}-f`} loading={busy}>Buat akun</Button></>}>
      <form id={`${id}-f`} onSubmit={submit} noValidate className="space-y-3">
        {errors.form ? <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{errors.form}</p> : null}
        {f("name", "Nama pemegang akun")}
        {f("phone", "Nomor WhatsApp (untuk login)", { inputMode: "tel" })}
        {f("email", "Email (opsional)", { inputMode: "email" })}
        <p className="text-[13px] text-muted">Sistem membuat sandi sementara. Kamu kirim ke dapur lewat WA, lalu dapur wajib menggantinya saat pertama masuk.</p>
      </form>
    </Dialog>
  );
}

/** Akun portal penjual untuk satu dapur (di panel Dapur mitra). */
export function KitchenMembers({ kitchenId, kitchenName, picName, picPhone }: { kitchenId: string; kitchenName: string; picName: string; picPhone: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["kitchen-members", kitchenId];
  const { data } = useQuery({ queryKey: key, queryFn: () => api<{ items: Member[]; login_url: string }>(`/kitchens/${kitchenId}/members`) });
  const [adding, setAdding] = useState(false);
  const [creds, setCreds] = useState<Credentials | null>(null);
  const [reset, setReset] = useState<Member | null>(null);
  const [toggle, setToggle] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: key });

  const doReset = async () => {
    if (!reset) return;
    setBusy(true);
    try {
      const r = await api<{ temp_password: string; login_url: string; login_id: string }>(`/kitchens/${kitchenId}/members/${reset.id}/reset`, { method: "POST" });
      setCreds({ name: reset.name, phone: reset.phone, ...r });
      setReset(null);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Gagal mereset sandi", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const doToggle = async () => {
    if (!toggle) return;
    setBusy(true);
    const status = toggle.status === "aktif" ? "nonaktif" : "aktif";
    try {
      await api(`/kitchens/${kitchenId}/members/${toggle.id}`, { method: "PATCH", body: { status } });
      toast({ title: status === "aktif" ? "Akun diaktifkan" : "Akun dinonaktifkan" });
      setToggle(null);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${kitchenId}-akun`} className="rounded-[18px] border border-line bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${kitchenId}-akun`} className="text-[17px] font-bold">Akun portal penjual</h2>
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>+ Buat akun</Button>
      </div>
      <p className="mt-1 text-[13px] text-muted">Dapur masuk di <span className="font-mono">{data?.login_url ?? "/penjual/masuk"}</span> untuk melihat pesanan, menandai siap dijemput, mengelola produk & stok, dan pencairan.</p>
      {!data ? null : data.items.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">Belum ada akun. Buat akun lalu kirim sandi sementara ke dapur lewat WA.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {data.items.map((m) => (
            <li key={m.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0">{m.name}</b>
                {m.status !== "aktif" ? <Chip tone="neutral">Nonaktif</Chip> : m.locked ? <Chip tone="warn">Terkunci</Chip> : m.must_change_password ? <Chip tone="yellow">Belum ganti sandi</Chip> : <Chip tone="success">Aktif</Chip>}
              </div>
              <p className="text-[13px] text-muted">{local(m.phone)}{m.email ? ` · ${m.email}` : ""} · {m.last_login_at ? `terakhir masuk ${dmt(m.last_login_at)}` : "belum pernah masuk"}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => setReset(m)}>Reset sandi</Button>
                <Button size="sm" variant="ghost" className={m.status === "aktif" ? "text-danger" : undefined} onClick={() => setToggle(m)}>{m.status === "aktif" ? "Nonaktifkan" : "Aktifkan"}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding ? <NewMember kitchenId={kitchenId} picName={picName} picPhone={picPhone} onClose={() => setAdding(false)} onCreated={(c) => { setAdding(false); setCreds(c); refresh(); }} /> : null}
      <CredentialsDialog kitchenId={kitchenId} kitchen={kitchenName} c={creds} onClose={() => setCreds(null)} />
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} onConfirm={() => void doReset()} loading={busy} title={`Reset sandi ${reset?.name ?? ""}?`} confirmLabel="Buat sandi sementara">
        <p>Sandi lama tidak berlaku lagi dan semua sesi masuk dicabut. Kamu akan mendapat sandi sementara baru untuk dikirim lewat WA.</p>
      </ConfirmDialog>
      <ConfirmDialog open={!!toggle} onClose={() => setToggle(null)} onConfirm={() => void doToggle()} loading={busy} tone={toggle?.status === "aktif" ? "danger" : "primary"}
        title={toggle?.status === "aktif" ? `Nonaktifkan akun ${toggle?.name}?` : `Aktifkan akun ${toggle?.name ?? ""}?`} confirmLabel={toggle?.status === "aktif" ? "Nonaktifkan" : "Aktifkan"}>
        <p>{toggle?.status === "aktif" ? "Akun langsung keluar dari portal penjual dan tidak bisa masuk lagi sampai diaktifkan." : "Akun bisa masuk lagi ke portal penjual dengan sandinya."}</p>
      </ConfirmDialog>
    </section>
  );
}
