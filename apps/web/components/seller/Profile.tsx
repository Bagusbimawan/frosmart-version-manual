"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button, ConfirmDialog, Dialog, Field, FROSMART_WA, PlaceholderChip, Switch, cn, inputClass, phoneDisplay, useToast, waLink } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { uploadFile } from "@/lib/upload";
import type { SellerMe, SellerNotifyPrefs } from "@/lib/seller";
import { SellerPasswordForm } from "./AuthForms";
import { InfoNote, Panel, SellerTitle } from "./Shell";
import { dayMonthTime, isoDay, monthYear } from "./fmt";

const DAYS = [[1, "Sen"], [2, "Sel"], [3, "Rab"], [4, "Kam"], [5, "Jum"], [6, "Sab"], [7, "Min"]] as const;
const NOTIFS: [keyof SellerNotifyPrefs, string, string][] = [
  ["new_order", "Pesanan baru dibayar", "Dikirim admin sebelum jam jemput"],
  ["low_stock", "Stok menipis", "Di bawah batas yang diatur"],
  ["payout_paid", "Pencairan dibayar", "Dengan bukti transfer"],
  ["review", "Ulasan baru", "Ringkasan harian"],
];

const maskPhone = (p: string) => { const l = phoneDisplay(p).replace(/\D/g, ""); return l.length >= 8 ? `${l.slice(0, 4)}-xxxx-${l.slice(-4)}` : phoneDisplay(p); };

export function SellerProfile({ me }: { me: SellerMe }) {
  const router = useRouter();
  const toast = useToast();
  const k = me.kitchen;
  const ids = { story: useId(), from: useId(), until: useId(), reason: useId() };
  const fileRef = useRef<HTMLInputElement>(null);

  // Profil di toko (diajukan, dicek admin)
  const [story, setStory] = useState(k.pending_story ?? k.story ?? "");
  const [cover, setCover] = useState<{ id: string; url: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [storyErr, setStoryErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const pending = !!k.profile_submitted_at;
  const dirty = story.trim() !== (k.pending_story ?? k.story ?? "").trim() || !!cover;

  const submitProfile = async () => {
    setBusy("profile");
    try {
      await api("/kitchen/profile", { method: "POST", body: { ...(story.trim() !== (k.story ?? "").trim() ? { story } : {}), ...(cover ? { cover_upload_id: cover.id } : {}) } });
      toast({ title: "Perubahan profil diajukan", description: "Tayang di toko setelah dicek admin." });
      setCover(null);
      router.refresh();
    } catch (e) {
      setStoryErr(e instanceof ApiError ? (e.fields.story ?? e.fields.cover ?? e.message) : "Coba lagi.");
    } finally {
      setBusy(null);
    }
  };
  const pickCover = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try {
      const u = await uploadFile(f, "kitchen_cover", { base: "/kitchen" });
      setCover({ id: u.upload_id, url: u.previewUrl });
    } catch (e) {
      toast({ tone: "error", title: "Foto gagal diunggah", description: e instanceof ApiError ? e.message : f.name });
    } finally {
      setUploading(false);
    }
  };

  // Tutup sementara
  const today = isoDay(new Date());
  const [closeOn, setCloseOn] = useState(!!k.closed_from);
  const [range, setRange] = useState({ from: k.closed_from?.slice(0, 10) ?? today, until: k.closed_until?.slice(0, 10) ?? today, reason: k.closed_reason ?? "" });
  const [closeErr, setCloseErr] = useState<Record<string, string>>({});
  const saveClosure = async (on: boolean) => {
    setBusy("closure");
    setCloseErr({});
    try {
      await api("/kitchen/settings", { method: "PATCH", body: { closure: on ? range : { from: "", until: "", reason: "" } } });
      setCloseOn(on);
      toast({ title: on ? "Tutup sementara disimpan" : "Tutup sementara dibatalkan" });
      router.refresh();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setCloseErr(Object.fromEntries(Object.entries(e.fields).map(([a, b]) => [a.replace("closure.", ""), b])));
      else toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(null);
    }
  };

  // Notifikasi WA
  const [prefs, setPrefs] = useState<SellerNotifyPrefs>(k.notify_prefs);
  const savePref = async (key: keyof SellerNotifyPrefs, val: boolean) => {
    const next = { ...prefs, [key]: val };
    setPrefs(next);
    try {
      await api("/kitchen/settings", { method: "PATCH", body: { notify_prefs: next } });
    } catch (e) {
      setPrefs(prefs);
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
  };

  // Keamanan akun
  const [pwOpen, setPwOpen] = useState(false);
  const [allOut, setAllOut] = useState(false);
  const logoutAll = async () => {
    setBusy("logout");
    try {
      await api("/kitchen/auth/logout-all", { method: "POST" });
      router.replace("/penjual/masuk");
      router.refresh();
    } catch (e) {
      toast({ tone: "error", title: "Belum berhasil", description: e instanceof ApiError ? e.message : "Coba lagi." });
      setBusy(null);
    }
  };

  const schedule = new Map((me.pickup_days ?? []).map((d) => [d.weekday, d.time]));
  const bank = k.payout_account_no ? `${k.payout_bank ?? ""} · ${k.payout_account_no}` : null;
  const shop = `/dapur/${k.slug}`;

  return (
    <>
      <SellerTitle title="Profil dapur" showOnMobile />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          <Panel>
            <h2 className="text-[18px] font-bold">Profil di toko</h2>
            <div className="mt-4 flex items-center gap-4">
              <span className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-line">
                {/* eslint-disable-next-line @next/next/no-img-element -- foto publik */}
                {cover?.url || k.image ? <img src={cover?.url || k.image} alt="" className="absolute inset-0 size-full object-cover" /> : null}
              </span>
              <span className="min-w-0 flex-1"><span className="block text-[18px] font-bold">{k.name}</span><span className="block truncate text-[14px] text-muted">frosmart…{shop}</span></span>
              <Link href={shop} target="_blank" className="inline-flex h-12 shrink-0 items-center rounded-xl border border-line px-4 font-bold">Lihat di toko</Link>
            </div>
            {pending ? <InfoNote tone="yellow" label="DICEK" className="mt-4">Perubahan diajukan {dayMonthTime(k.profile_submitted_at!)}, menunggu dicek admin. Toko masih menampilkan versi lama.</InfoNote> : null}
            {k.profile_reject_reason && !pending ? <InfoNote tone="yellow" label="REVISI" className="mt-4">Perubahan terakhir belum disetujui: {k.profile_reject_reason}</InfoNote> : null}
            <div className="mt-4">
              <label htmlFor={ids.story} className="mb-1.5 block font-bold">Cerita dapur</label>
              <textarea id={ids.story} rows={3} value={story} maxLength={1000} onChange={(e) => { setStory(e.target.value); setStoryErr(""); }}
                aria-invalid={!!storyErr || undefined} className={cn(inputClass, "h-auto py-3")} />
              {storyErr ? <p className="mt-1 text-sm text-danger">{storyErr}</p> : <p className="mt-1.5 text-[14px] text-muted">Perubahan cerita & foto tayang setelah dicek admin.</p>}
            </div>
            <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
              className="mt-4 flex w-full items-center gap-4 rounded-xl border-2 border-dashed border-line bg-paper p-4 text-left hover:border-purple">
              <span aria-hidden className="grid size-11 place-items-center rounded-lg bg-purple-soft text-purple"><Plus className="size-5" /></span>
              <span><span className="block font-bold">{uploading ? "Mengunggah…" : cover ? "Foto sampul baru dipilih" : "Ganti foto sampul"}</span><span className="text-[14px] text-muted">Rasio 3:1 · foto dapur atau produk</span></span>
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Pilih foto sampul" onChange={(e) => void pickCover(e.target.files?.[0])} />
            {dirty ? <div className="mt-4 flex justify-end"><Button loading={busy === "profile"} disabled={uploading} onClick={() => void submitProfile()}>Ajukan perubahan profil</Button></div> : null}
          </Panel>

          <Panel>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[18px] font-bold">Jadwal jemput</h2>
              <a href={waLink(FROSMART_WA, `Halo admin Frosmart, saya dari ${k.name}, ingin mengubah jadwal jemput.`)} target="_blank" rel="noopener noreferrer"
                className="inline-flex h-12 items-center rounded-xl border border-line px-4 font-bold">Ajukan perubahan</a>
            </div>
            <ul className="mt-4 grid grid-cols-7 gap-2 text-center">
              {DAYS.map(([wd, label]) => {
                const t = schedule.get(wd);
                return (
                  <li key={wd}>
                    <span className="block text-[14px] font-semibold">{label}</span>
                    <span className={cn("mt-2 block rounded-lg py-2.5 font-mono text-[14px]", t ? "bg-purple-soft font-semibold text-purple" : "border border-dashed border-line text-muted/60")}>{t ?? "libur"}</span>
                  </li>
                );
              })}
            </ul>
            <InfoNote className="mt-4">Jadwal jemput diatur bersama admin karena terkait jadwal kurir. Untuk libur mendadak, pakai &ldquo;Tutup sementara&rdquo;.</InfoNote>
          </Panel>

          <Panel>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[18px] font-bold">Tutup sementara</h2>
              <Switch checked={closeOn} disabled={busy === "closure"} label="Tutup sementara" labelHidden
                onChange={(v) => (v ? setCloseOn(true) : void saveClosure(false))} />
            </div>
            <fieldset disabled={!closeOn} className="mt-3 space-y-4 disabled:opacity-60">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Mulai" htmlFor={ids.from} error={closeErr.from}>
                  <input id={ids.from} type="date" min={today} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} className={cn(inputClass, "h-12")} />
                </Field>
                <Field label="Sampai" htmlFor={ids.until} error={closeErr.until}>
                  <input id={ids.until} type="date" min={range.from} value={range.until} onChange={(e) => setRange({ ...range, until: e.target.value })} className={cn(inputClass, "h-12")} />
                </Field>
              </div>
              <Field label="Alasan (untuk admin)" htmlFor={ids.reason} error={closeErr.reason}>
                <input id={ids.reason} value={range.reason} maxLength={200} onChange={(e) => setRange({ ...range, reason: e.target.value })} placeholder="Mis. servis freezer" className={cn(inputClass, "h-12")} />
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[14px] text-muted">Saat tutup, produk tetap tampil dengan label &ldquo;Dapur libur sampai …&rdquo; dan tidak bisa dibeli.</p>
                <Button loading={busy === "closure"} onClick={() => void saveClosure(true)}>Simpan</Button>
              </div>
            </fieldset>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Data kemitraan" id="mitra-h">
            <dl className="divide-y divide-line text-[15px]">
              {([
                ["PIC", `${k.pic_name} · ${maskPhone(k.pic_phone)}`],
                ["Alamat pickup", k.pickup_address],
                ["PIRT", k.pirt_no ? <span className="font-mono">{k.pirt_no}</span> : <PlaceholderChip>[NO. PIRT]</PlaceholderChip>],
                ["Halal", k.halal_no ? <span className="font-mono">{k.halal_no}</span> : <PlaceholderChip>[NO. HALAL]</PlaceholderChip>],
                ["Rekening pencairan", bank ? <span className="font-mono">{bank}</span> : <PlaceholderChip>[BANK · NO. REKENING]</PlaceholderChip>],
                ["Mitra sejak", k.since ? monthYear(k.since) : "—"],
              ] as [string, React.ReactNode][]).map(([t, d]) => (
                <div key={t} className="grid grid-cols-[150px_1fr] gap-3 py-2.5"><dt className="text-muted">{t}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{d}</dd></div>
              ))}
            </dl>
            <InfoNote className="mt-3">Data kemitraan hanya bisa diubah admin. Chat admin kalau ada yang berubah.</InfoNote>
          </Panel>

          <Panel title="Notifikasi WhatsApp" id="notif-h">
            <ul className="divide-y divide-line">
              {NOTIFS.map(([key, t, d]) => (
                <li key={key} className="flex items-center justify-between gap-3 py-3">
                  <span><span className="block font-bold">{t}</span><span className="text-[14px] text-muted">{d}</span></span>
                  <Switch checked={prefs[key]} onChange={(v) => void savePref(key, v)} label={t} labelHidden />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-muted">Permintaan kronologi komplain selalu dikirim karena ada batas waktu.</p>
          </Panel>

          <Panel title="Keamanan akun" id="aman-h">
            <dl className="divide-y divide-line text-[15px]">
              <div className="grid grid-cols-[150px_1fr] gap-3 py-2.5"><dt className="text-muted">Masuk dengan</dt><dd>WA {maskPhone(me.member.phone)}</dd></div>
              <div className="grid grid-cols-[150px_1fr] gap-3 py-2.5"><dt className="text-muted">Terakhir masuk</dt>
                <dd>{me.member.last_login_at ? `${dayMonthTime(me.member.last_login_at)}${me.member.last_login_ua ? ` · ${me.member.last_login_ua}` : ""}` : "—"}</dd></div>
            </dl>
            <div className="mt-4 flex flex-wrap gap-3">
              <Button variant="outline" onClick={() => setPwOpen(true)}>Ganti kata sandi</Button>
              <Button variant="outline" className="border-danger/60 text-danger" onClick={() => setAllOut(true)}>Keluar dari semua perangkat</Button>
            </div>
          </Panel>
        </div>
      </div>

      <Dialog open={pwOpen} onClose={() => setPwOpen(false)} title="Ganti kata sandi"><SellerPasswordForm onDone={() => setPwOpen(false)} /></Dialog>
      <ConfirmDialog open={allOut} onClose={() => setAllOut(false)} onConfirm={() => void logoutAll()} loading={busy === "logout"} tone="danger"
        title="Keluar dari semua perangkat?" confirmLabel="Keluar dari semua perangkat">
        <p>Semua sesi portal penjual (termasuk perangkat ini) dikeluarkan. Kamu perlu masuk lagi dengan nomor WhatsApp dan kata sandi.</p>
      </ConfirmDialog>
    </>
  );
}
