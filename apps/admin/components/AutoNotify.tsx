"use client";

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ConfirmDialog, PlaceholderChip, SkeletonList, cn, dateTimeWIB, inputClass, useToast } from "@frosmart/ui";
import type { ChipTone } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { useSave } from "@/lib/useSave";
import { Toggle } from "./Products";
import { MobileTop } from "./Shell";

type Channel = "email" | "wa";
type DeliveryStatus = "antre" | "terkirim" | "gagal" | "dilewati";
interface Delivery { id: number; channel: Channel; status: DeliveryStatus; recipient: string | null; attempts: number; error: string | null; sent_at: string | null; created_at: string; title: string; order_no: string | null }
interface WaInfo {
  status: "belum_terhubung" | "menunggu_scan" | "terhubung" | "terputus" | "worker_mati";
  error?: string; updated_at?: string; worker_enabled: boolean; official_label: string;
  phone_label?: string; is_official?: boolean; qr_png?: string; qr_expires?: string;
}
interface AutoNotifyData {
  settings: { email: boolean; wa: boolean };
  email: { configured: boolean; from: string };
  wa: WaInfo;
  stats: Record<Channel, Partial<Record<DeliveryStatus, number>>>;
  recent: Delivery[];
}

const STATUS: Record<DeliveryStatus, [string, ChipTone]> = {
  terkirim: ["Terkirim", "success"], antre: ["Antre", "ice"], gagal: ["Gagal", "danger"], dilewati: ["Dilewati", "neutral"],
};
const WA_STATUS: Record<WaInfo["status"], [string, ChipTone]> = {
  terhubung: ["Terhubung", "success"], menunggu_scan: ["Menunggu scan", "yellow"], terputus: ["Menyambung ulang", "warn"],
  belum_terhubung: ["Belum terhubung", "neutral"], worker_mati: ["Worker tidak berjalan", "danger"],
};

function Stats({ s }: { s: Partial<Record<DeliveryStatus, number>> }) {
  return (
    <p className="mt-3 font-mono text-[13px] text-muted">
      24 jam terakhir: {s.terkirim ?? 0} terkirim · {s.gagal ?? 0} gagal · {s.antre ?? 0} antre · {s.dilewati ?? 0} dilewati
    </p>
  );
}

function TestSend({ channel, disabled, placeholder }: { channel: Channel; disabled: boolean; placeholder: string }) {
  const fid = useId();
  const toast = useToast();
  const [to, setTo] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setErr("");
    try {
      await api("/auto-notify/test", { method: "POST", body: { channel, to } });
      toast({ title: channel === "email" ? "Email tes terkirim" : "Pesan tes dikirim ke antrean WhatsApp", description: channel === "wa" ? "Cek WhatsApp di nomor tujuan dalam beberapa detik." : undefined });
    } catch (e) {
      setErr(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : "Koneksi terputus. Coba lagi.");
    } finally { setBusy(false); }
  };
  return (
    <div className="mt-4 border-t border-line pt-4">
      <label htmlFor={fid} className="mb-1 block text-[14px] font-bold">{channel === "email" ? "Kirim email tes ke" : "Kirim pesan tes ke nomor"}</label>
      <div className="flex flex-wrap gap-2">
        <input id={fid} value={to} onChange={(e) => setTo(e.target.value)} placeholder={placeholder} inputMode={channel === "wa" ? "tel" : "email"}
          className={cn(inputClass, "h-11 min-w-[220px] flex-1", channel === "wa" && "font-mono")} disabled={disabled} aria-describedby={err ? `${fid}-e` : undefined} />
        <Button variant="outline" className="h-11" loading={busy} disabled={disabled || !to.trim()} onClick={send}>Kirim tes</Button>
      </div>
      {err ? <p id={`${fid}-e`} className="mt-1 text-[13px] text-danger">{err}</p> : null}
    </div>
  );
}

function WaPanel({ wa, refresh }: { wa: WaInfo; refresh: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const cmd = async (path: string, ok: string) => {
    setBusy(true);
    try { await api(path, { method: "POST" }); toast({ title: ok }); setTimeout(refresh, 1500); }
    catch (e) { toast({ tone: "error", title: "Gagal", description: e instanceof ApiError ? e.message : "Koneksi terputus. Coba lagi." }); }
    finally { setBusy(false); setConfirmLogout(false); }
  };
  const [label, tone] = WA_STATUS[wa.status];
  return (
    <div className="mt-4 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[14px] font-bold">Nomor pengirim</span>
        <Chip tone={tone}>{label}</Chip>
        {wa.phone_label ? <span className="font-mono text-[15px] font-semibold">{wa.phone_label}</span> : null}
        {wa.phone_label && wa.is_official === false ? <span className="text-[13px] text-muted">bukan nomor resmi {wa.official_label}</span> : null}
      </div>
      {wa.error ? <p role="status" className="mt-2 text-[14px] text-warn">{wa.error}</p> : null}

      {wa.status === "worker_mati" ? (
        <p className="mt-3 text-[14px] text-muted">{wa.worker_enabled ? "Layanan worker belum berjalan atau tidak bisa membuka sesi WhatsApp. Jalankan worker, lalu muat ulang halaman ini." : "WhatsApp otomatis dimatikan di server (WA_AUTO_ENABLED=false)."}</p>
      ) : null}

      {wa.status === "belum_terhubung" ? (
        <div className="mt-3">
          <p className="text-[14px] text-muted">Tautkan nomor seperti WhatsApp Web. Siapkan HP dengan nomor yang akan dipakai mengirim notifikasi.</p>
          <Button className="mt-3 h-11" loading={busy} onClick={() => cmd("/auto-notify/wa/pair", "Menyiapkan kode QR…")}>Hubungkan WhatsApp</Button>
        </div>
      ) : null}

      {wa.status === "menunggu_scan" ? (
        <div className="mt-3 flex flex-wrap items-start gap-5">
          {wa.qr_png ? <img src={wa.qr_png} alt="Kode QR untuk menautkan WhatsApp" width={224} height={224} className="rounded-lg border border-line bg-white p-2" /> : <div className="grid size-[224px] place-items-center rounded-lg border border-dashed border-line text-[13px] text-muted">Menyiapkan kode QR…</div>}
          <ol className="max-w-[340px] list-decimal space-y-1.5 pl-5 text-[14px]">
            <li>Buka WhatsApp di HP nomor pengirim.</li>
            <li>Ketuk <b>Perangkat tertaut</b>, lalu <b>Tautkan perangkat</b>.</li>
            <li>Arahkan kamera ke kode ini. Kode berganti otomatis tiap beberapa detik.</li>
            {wa.qr_expires ? <li className="list-none pt-1 text-[13px] text-muted">Halaman ini memperbarui kode sendiri.</li> : null}
          </ol>
        </div>
      ) : null}

      {wa.status === "terhubung" || wa.status === "terputus" ? (
        <Button variant="outline" className="mt-3 h-11 text-danger" loading={busy} onClick={() => setConfirmLogout(true)}>Putuskan nomor</Button>
      ) : null}

      <ConfirmDialog open={confirmLogout} onClose={() => setConfirmLogout(false)} onConfirm={() => cmd("/auto-notify/wa/logout", "Nomor diputuskan")} loading={busy}
        title="Putuskan nomor WhatsApp?" confirmLabel="Ya, putuskan" tone="danger">
        Notifikasi WhatsApp otomatis berhenti sampai nomor ditautkan lagi. Pesan yang sedang antre akan menunggu hingga 6 jam.
      </ConfirmDialog>
    </div>
  );
}

/** Pengaturan › Notifikasi otomatis: email & WhatsApp status pesanan ke pembeli. */
export function AutoNotifySettings() {
  const qc = useQueryClient();
  const { data, isError, refetch } = useQuery({
    queryKey: ["auto-notify"], queryFn: () => api<AutoNotifyData>("/auto-notify"),
    refetchInterval: (q) => (q.state.data?.wa.status === "menunggu_scan" ? 2_000 : 15_000),
  });
  const { save, errors, busy } = useSave();
  const [confirm, setConfirm] = useState<{ channel: Channel; on: boolean } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["auto-notify"] });

  if (isError) return <div className="p-8"><p className="text-danger">Gagal memuat pengaturan notifikasi.</p><Button variant="outline" className="mt-3" onClick={() => void refetch()}>Coba lagi</Button></div>;
  if (!data) return <div className="p-8"><SkeletonList rows={4} /></div>;

  const apply = async () => {
    if (!confirm) return;
    const next = { ...data.settings, [confirm.channel]: confirm.on };
    if (await save("/auto-notify", "PUT", next, confirm.on ? "Notifikasi otomatis dinyalakan" : "Notifikasi otomatis dimatikan")) refresh();
    setConfirm(null);
  };
  const ask = (channel: Channel, on: boolean) => (on ? setConfirm({ channel, on }) : void save("/auto-notify", "PUT", { ...data.settings, [channel]: false }, "Notifikasi otomatis dimatikan").then((r) => r && refresh()));

  return (
    <>
      <MobileTop back="/lainnya" title="Notifikasi otomatis" />
      <div className="max-w-[1080px] px-4 py-4 sm:px-8 sm:py-7">
        <h1 className="font-heading hidden text-[36px] leading-none lg:block">Notifikasi otomatis</h1>
        <p className="mt-2 max-w-[720px] text-[15px] text-muted">Kabar status pesanan (pembayaran diterima, bukti perlu diganti, dikemas, sedang diantar, sudah sampai, dibatalkan, refund) dikirim otomatis ke pembeli. Isinya sama dengan notifikasi di akun pembeli. Tombol WA manual di panel tetap bisa dipakai untuk pesan tambahan.</p>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-[18px] border border-line bg-white p-5" aria-labelledby="an-email">
            <div className="flex items-start justify-between gap-4">
              <div><h2 id="an-email" className="text-[17px] font-bold">Email</h2>
                <p className="mt-1 text-[14px] text-muted">Dikirim ke email akun pembeli, kecuali pembeli mematikannya di pengaturan notifikasi.</p></div>
              <Toggle on={data.settings.email} label="Kirim email otomatis ke pembeli" disabled={!data.email.configured || busy} onChange={(v) => ask("email", v)} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[14px]">
              <span className="font-bold">Pengirim</span>
              {data.email.configured ? <span className="font-mono">{data.email.from}</span> : <PlaceholderChip>[SMTP BELUM DIATUR]</PlaceholderChip>}
            </div>
            {!data.email.configured ? <p className="mt-2 text-[13px] text-muted">Isi SMTP_HOST, SMTP_PORT, SMTP_USERNAME, SMTP_PASSWORD, dan SMTP_FROM di server, lalu jalankan ulang API dan worker.</p> : null}
            {errors.email ? <p className="mt-2 text-[13px] text-danger">{errors.email}</p> : null}
            <Stats s={data.stats.email} />
            <TestSend channel="email" disabled={!data.email.configured} placeholder="nama@contoh.com" />
          </section>

          <section className="rounded-[18px] border border-line bg-white p-5" aria-labelledby="an-wa">
            <div className="flex items-start justify-between gap-4">
              <div><h2 id="an-wa" className="text-[17px] font-bold">WhatsApp</h2>
                <p className="mt-1 text-[14px] text-muted">Info pembayaran dan pengiriman selalu dikirim. Notifikasi pesanan lainnya mengikuti pilihan pembeli.</p></div>
              <Toggle on={data.settings.wa} label="Kirim WhatsApp otomatis ke pembeli" disabled={!data.wa.worker_enabled || busy} onChange={(v) => ask("wa", v)} />
            </div>
            <div className="mt-3 rounded-xl border border-dashed border-warn/50 bg-warn-soft p-3 text-[14px] text-warn">
              <b>Memakai WhatsApp Web, bukan API resmi WhatsApp Business.</b> WhatsApp bisa membatasi atau memblokir nomor yang dianggap mengirim spam. Sebaiknya pakai nomor khusus notifikasi, bukan nomor resmi {data.wa.official_label}. Pesan dikirim berjeda beberapa detik.
            </div>
            {errors.wa ? <p className="mt-2 text-[13px] text-danger">{errors.wa}</p> : null}
            <WaPanel wa={data.wa} refresh={refresh} />
            <Stats s={data.stats.wa} />
            <TestSend channel="wa" disabled={data.wa.status !== "terhubung"} placeholder="0812-3456-7890" />
          </section>
        </div>

        <section className="mt-5 overflow-hidden rounded-[18px] border border-line bg-white" aria-labelledby="an-log">
          <h2 id="an-log" className="border-b border-line px-5 py-4 text-[17px] font-bold">Kiriman terakhir</h2>
          {data.recent.length === 0 ? <p className="px-5 py-6 text-[14px] text-muted">Belum ada kiriman. Kiriman muncul di sini setelah ada perubahan status pesanan.</p> : (
            <>
            <ul className="divide-y divide-line lg:hidden">
              {data.recent.map((d) => {
                const [l, t] = STATUS[d.status];
                return (
                  <li key={d.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2"><span className="font-semibold">{d.title}</span><Chip tone={t}>{l}</Chip></div>
                    <p className="mt-0.5 font-mono text-[12px] text-muted">{d.channel === "wa" ? "WhatsApp" : "Email"} · {d.order_no ?? "–"} · {dateTimeWIB(d.sent_at ?? d.created_at)}</p>
                    {d.recipient || d.error ? <p className="mt-0.5 text-[13px] text-muted">{[d.recipient, d.error].filter(Boolean).join(" · ")}</p> : null}
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto lg:block" tabIndex={0} aria-label="Tabel kiriman terakhir">
              <table className="w-full min-w-[760px] text-left text-[14px]">
                <thead className="label-mono bg-admin-bg text-muted"><tr>
                  <th scope="col" className="px-5 py-2.5">Waktu</th><th scope="col" className="px-3 py-2.5">Pesanan</th><th scope="col" className="px-3 py-2.5">Kabar</th>
                  <th scope="col" className="px-3 py-2.5">Kanal</th><th scope="col" className="px-3 py-2.5">Penerima</th><th scope="col" className="px-3 py-2.5">Status</th><th scope="col" className="px-5 py-2.5">Keterangan</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {data.recent.map((d) => {
                    const [l, t] = STATUS[d.status];
                    return (
                      <tr key={d.id}>
                        <td className="whitespace-nowrap px-5 py-2.5 font-mono text-[13px]">{dateTimeWIB(d.sent_at ?? d.created_at)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[13px]">{d.order_no ?? "–"}</td>
                        <td className="px-3 py-2.5">{d.title}</td>
                        <td className="px-3 py-2.5">{d.channel === "wa" ? "WhatsApp" : "Email"}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[13px]">{d.recipient ?? "–"}</td>
                        <td className="px-3 py-2.5"><Chip tone={t}>{l}</Chip></td>
                        <td className="px-5 py-2.5 text-[13px] text-muted">{d.error ?? ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </section>
      </div>

      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={apply} loading={busy}
        title={confirm?.channel === "wa" ? "Nyalakan WhatsApp otomatis?" : "Nyalakan email otomatis?"} confirmLabel="Ya, nyalakan"
        requireCheck={confirm?.channel === "wa" ? "Saya paham risiko pembatasan nomor oleh WhatsApp" : undefined}>
        Mulai sekarang setiap perubahan status pesanan langsung dikirim ke pembeli tanpa ditekan admin.
        {confirm?.channel === "wa" && data.wa.status !== "terhubung" ? " Nomor WhatsApp belum terhubung: pesan akan menunggu sampai nomor ditautkan (paling lama 6 jam)." : ""}
      </ConfirmDialog>
    </>
  );
}
