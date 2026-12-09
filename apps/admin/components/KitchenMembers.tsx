"use client";

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ConfirmDialog, CopyButton, Dialog, WaButton, cn, inputClass, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { timeWIB } from "@/lib/format";
import { logWa } from "./wa";

interface Member { id: string; name: string; phone: string; email: string | null; status: string; must_change_password: boolean; locked: boolean; last_login_at: string | null; linked_account: boolean }
interface Invite { invite_url: string; expires_at: string; purpose: "aktivasi" | "reset"; wa_text: string; phone: string }
interface Sent { name: string; invite: Invite; linked?: boolean }

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dmt = (iso: string) => { const d = new Date(new Date(iso).getTime() + 7 * 3600_000); return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${timeWIB(iso)}`; };
const local = (p: string) => "0" + p.replace(/^62/, "");

/** Tautan aktivasi / atur ulang sandi: sekali pakai, dikirim admin lewat WA. */
function InviteDialog({ kitchenId, s, onClose }: { kitchenId: string; s: Sent | null; onClose: () => void }) {
  const toast = useToast();
  if (!s) return null;
  const inv = s.invite;
  const act = inv.purpose === "aktivasi";
  return (
    <Dialog open onClose={onClose} title={act ? "Kirim tautan aktivasi" : "Kirim tautan atur ulang sandi"}
      footer={<Button variant="outline" onClick={onClose}>Selesai</Button>}>
      <div className="space-y-3 text-[15px]">
        <p>
          {act ? <>Tautan untuk <b>{s.name}</b> berlaku sampai <b>{dmt(inv.expires_at)}</b> dan hanya bisa dipakai sekali. </> : <>Tautan berlaku sampai <b>{dmt(inv.expires_at)}</b>. Sandi lama tetap berlaku sampai tautan dipakai. </>}
          {s.linked ? "Nomor ini sudah punya akun Frosmart, jadi dapur cukup memasukkan kata sandi akun itu." : act ? "Dapur membuat kata sandinya sendiri saat membuka tautan." : ""}
        </p>
        <div className="flex items-center gap-2 rounded-xl bg-bg p-3">
          <span className="min-w-0 flex-1 font-mono text-sm [overflow-wrap:anywhere]">{inv.invite_url}</span>
          <CopyButton value={inv.invite_url} compact />
        </div>
        <WaButton phone={inv.phone} text={inv.wa_text} editable block recipientName={s.name}
          onOpened={(t) => { logWa({ template_key: act ? "aktivasi_penjual" : "reset_sandi_penjual", phone: inv.phone, text: t.replace(inv.invite_url, "[tautan]"), entity: "kitchen", entity_id: kitchenId }); toast({ title: "WA dibuka" }); }}>
          Kirim lewat WhatsApp
        </WaButton>
      </div>
    </Dialog>
  );
}

function NewMember({ kitchenId, picName, picPhone, onCreated, onClose }: { kitchenId: string; picName: string; picPhone: string; onCreated: (s: Sent) => void; onClose: () => void }) {
  const id = useId();
  const [v, setV] = useState({ name: picName, phone: local(picPhone), email: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await api<{ invite: Invite; linked_existing: boolean; member: Member }>(`/kitchens/${kitchenId}/members`, { method: "POST", body: v });
      onCreated({ name: r.member.name, invite: r.invite, linked: r.linked_existing });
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
      footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button type="submit" form={`${id}-f`} loading={busy}>Buat & buat tautan</Button></>}>
      <form id={`${id}-f`} onSubmit={submit} noValidate className="space-y-3">
        {errors.form ? <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{errors.form}</p> : null}
        {f("name", "Nama pemegang akun")}
        {f("phone", "Nomor WhatsApp (untuk login)", { inputMode: "tel" })}
        {f("email", "Email (opsional)", { inputMode: "email" })}
        <p className="text-[13px] text-muted">Sistem membuat tautan aktivasi (berlaku 7 hari, sekali pakai). Kirim ke dapur lewat WA; dapur membuat kata sandinya sendiri.</p>
      </form>
    </Dialog>
  );
}

/** Akun portal penjual untuk satu dapur (di panel Dapur mitra). */
export function KitchenMembers({ kitchenId, picName, picPhone }: { kitchenId: string; kitchenName?: string; picName: string; picPhone: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["kitchen-members", kitchenId];
  const { data } = useQuery({ queryKey: key, queryFn: () => api<{ items: Member[]; login_url: string }>(`/kitchens/${kitchenId}/members`) });
  const [adding, setAdding] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [reset, setReset] = useState<Member | null>(null);
  const [toggle, setToggle] = useState<Member | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: key });

  const doReset = async () => {
    if (!reset) return;
    setBusy(true);
    try {
      const r = await api<{ invite: Invite }>(`/kitchens/${kitchenId}/members/${reset.id}/invite`, { method: "POST" });
      setSent({ name: reset.name, invite: r.invite, linked: reset.linked_account });
      setReset(null);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Tautan belum dibuat", description: e instanceof ApiError ? e.message : "Coba lagi." });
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
      <p className="mt-1 text-[13px] text-muted">Dapur masuk di <span className="font-mono">{data?.login_url ?? "/penjual/masuk"}</span> untuk melihat pesanan, menandai siap dijemput, mengelola produk & stok, dan mengajukan pencairan.</p>
      {!data ? null : data.items.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-3 text-sm text-muted">Belum ada akun. Buat akun lalu kirim tautan aktivasi ke dapur lewat WA.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {data.items.map((m) => (
            <li key={m.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <b className="min-w-0">{m.name}</b>
                {m.status === "diundang" ? <Chip tone="yellow">Belum aktivasi</Chip> : m.status !== "aktif" ? <Chip tone="neutral">Nonaktif</Chip> : m.locked ? <Chip tone="warn">Terkunci</Chip> : <Chip tone="success">Aktif</Chip>}
                {m.linked_account ? <Chip tone="neutral">Akun pembeli</Chip> : null}
              </div>
              <p className="text-[13px] text-muted">{local(m.phone)}{m.email ? ` · ${m.email}` : ""} · {m.last_login_at ? `terakhir masuk ${dmt(m.last_login_at)}` : "belum pernah masuk"}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {m.status === "diundang" ? <Button size="sm" variant="ghost" onClick={() => setReset(m)}>Kirim ulang tautan aktivasi</Button>
                  : m.status === "aktif" && !m.linked_account ? <Button size="sm" variant="ghost" onClick={() => setReset(m)}>Tautan atur ulang sandi</Button> : null}
                {m.status !== "diundang" ? <Button size="sm" variant="ghost" className={m.status === "aktif" ? "text-danger" : undefined} onClick={() => setToggle(m)}>{m.status === "aktif" ? "Nonaktifkan" : "Aktifkan"}</Button> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding ? <NewMember kitchenId={kitchenId} picName={picName} picPhone={picPhone} onClose={() => setAdding(false)} onCreated={(c) => { setAdding(false); setSent(c); refresh(); }} /> : null}
      <InviteDialog kitchenId={kitchenId} s={sent} onClose={() => setSent(null)} />
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} onConfirm={() => void doReset()} loading={busy}
        title={reset?.status === "diundang" ? `Buat tautan aktivasi baru untuk ${reset?.name ?? ""}?` : `Buat tautan atur ulang sandi ${reset?.name ?? ""}?`} confirmLabel="Buat tautan">
        <p>Tautan lama untuk akun ini tidak berlaku lagi. {reset?.status === "diundang" ? "Tautan baru berlaku 7 hari." : "Tautan berlaku 24 jam; setelah dipakai semua sesi masuk dicabut."}</p>
      </ConfirmDialog>
      <ConfirmDialog open={!!toggle} onClose={() => setToggle(null)} onConfirm={() => void doToggle()} loading={busy} tone={toggle?.status === "aktif" ? "danger" : "primary"}
        title={toggle?.status === "aktif" ? `Nonaktifkan akun ${toggle?.name}?` : `Aktifkan akun ${toggle?.name ?? ""}?`} confirmLabel={toggle?.status === "aktif" ? "Nonaktifkan" : "Aktifkan"}>
        <p>{toggle?.status === "aktif" ? "Akun langsung keluar dari portal penjual dan tidak bisa masuk lagi sampai diaktifkan." : "Akun bisa masuk lagi ke portal penjual dengan sandinya."}</p>
      </ConfirmDialog>
    </section>
  );
}
