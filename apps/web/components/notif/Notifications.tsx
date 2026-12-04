"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn, useToast } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { api, ApiError } from "@/lib/api-client";
import type { Notif, Notifs } from "@/lib/types";
import { waFrosmart } from "@/lib/wa";

const TABS: [string, string][] = [["semua", "Semua"], ["pesanan", "Pesanan"], ["pembayaran", "Pembayaran"], ["info", "Info"]];

const ICON: Record<Notif["tone"], [string, string]> = {
  ice: ["→", "bg-ice text-ice-ink"],
  pay: ["Rp", "bg-yellow-soft text-yellow-ink"],
  success: ["✓", "bg-success-soft text-success"],
  warn: ["!", "bg-warn-soft text-warn"],
  info: ["i", "bg-purple-soft text-purple"],
};

function wibDay(d: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(d);
}

function groupOf(iso: string) {
  const now = new Date();
  const d = new Date(iso);
  const diff = Math.round((new Date(wibDay(now)).getTime() - new Date(wibDay(d)).getTime()) / 86_400_000);
  return diff <= 0 ? "Hari ini" : diff === 1 ? "Kemarin" : diff <= 7 ? "Minggu lalu" : "Lebih lama";
}

function when(iso: string) {
  const g = groupOf(iso);
  const fmt = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", ...(g === "Hari ini" || g === "Kemarin" ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } : { day: "numeric", month: "short" }) } as Intl.DateTimeFormatOptions);
  return fmt.format(new Date(iso)).replace(":", ".").replace(/\.$/, "");
}

function Toggle({ label, desc, checked, onChange, disabled }: { label: string; desc: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2">
      <span><span className="block font-bold">{label}</span><span className="block text-[13px] text-muted">{desc}</span></span>
      <span className="relative inline-flex">
        <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span aria-hidden className="h-[26px] w-11 rounded-full bg-[#dcd8e3] transition-colors peer-checked:bg-purple peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-purple" />
        <span aria-hidden className="absolute left-[3px] top-[3px] size-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-[18px]" />
      </span>
    </label>
  );
}

function Prefs({ data }: { data: Notifs }) {
  const toast = useToast();
  const [p, setP] = useState({ whatsapp: data.prefs.whatsapp ?? true, email: data.prefs.email ?? true, promo: data.prefs.promo ?? false });
  const save = async (next: typeof p) => {
    const prev = p;
    setP(next);
    try {
      await api("/me/notif-prefs", { method: "PUT", body: next });
    } catch (e) {
      setP(prev);
      toast({ tone: "error", title: "Preferensi belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
  };
  return (
    <section aria-labelledby="kanal-h" className="rounded-[18px] border border-line bg-white px-5 py-4">
      <h2 id="kanal-h" className="text-[17px] font-bold">Kirim kabar lewat</h2>
      <div className="mt-1 divide-y divide-transparent">
        <Toggle label="WhatsApp" desc={`Status pembayaran & pengiriman ke ${data.phone_masked}`} checked={p.whatsapp} onChange={(v) => save({ ...p, whatsapp: v })} />
        <Toggle label="Email" desc="Ringkasan pesanan & struk" checked={p.email} onChange={(v) => save({ ...p, email: v })} />
        <Toggle label="Promo dapur baru" desc="Maksimal 1 pesan per minggu" checked={p.promo} onChange={(v) => save({ ...p, promo: v })} />
      </div>
      <p className="mt-2 border-t border-line pt-3 text-[13px] leading-relaxed text-muted">Notifikasi pesanan penting (pembayaran, bukti ditolak, pengiriman) selalu dikirim lewat WhatsApp.</p>
    </section>
  );
}

/** Notifikasi.jpg / Notifikasi-M.jpg */
export function Notifications({ data, tab }: { data: Notifs; tab: string }) {
  const router = useRouter();
  const toast = useToast();
  const [readAll, setReadAll] = useState(false);
  const groups = new Map<string, Notif[]>();
  for (const n of data.items) {
    const g = groupOf(n.created_at);
    groups.set(g, [...(groups.get(g) ?? []), n]);
  }
  const markAll = async () => {
    try {
      await api("/notifications/read-all", { method: "POST" });
      setReadAll(true);
      router.refresh();
    } catch (e) {
      toast({ tone: "error", title: "Gagal", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
  };
  const open = (n: Notif) => {
    if (!n.read_at && !readAll) void api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => undefined);
    if (n.link) router.push(n.link);
  };
  return (
    <>
      <MobileBackHeader title="Notifikasi" backHref="/akun" right={data.unread && !readAll ? <button type="button" onClick={markAll} className="px-3 text-[15px] font-bold text-purple">Tandai dibaca</button> : null} />
      <div className="mx-auto grid grid-cols-1 max-w-[1280px] items-start gap-5 px-4 pb-16 pt-4 sm:px-6 sm:pt-10 lg:grid-cols-[1fr_320px] min-[1328px]:px-0">
        <div className="min-w-0">
          <div className="hidden items-center justify-between sm:flex">
            <h1 className="font-heading text-[40px] leading-none">Notifikasi</h1>
            {data.unread && !readAll ? <button type="button" onClick={markAll} className="text-[15px] font-bold text-purple hover:underline">Tandai semua dibaca</button> : null}
          </div>
          <h1 className="sr-only">Notifikasi</h1>
          <nav aria-label="Jenis notifikasi" className="flex gap-2 overflow-x-auto sm:mt-5">
            {TABS.map(([k, l]) => (
              <Link key={k} href={k === "semua" ? "/notifikasi" : `/notifikasi?tab=${k}`} aria-current={tab === k ? "page" : undefined}
                className={cn("flex h-10 shrink-0 items-center rounded-full border px-4 text-[15px] font-bold", tab === k ? "border-ink bg-ink text-white" : "border-line bg-white")}>
                {l}{k === "semua" && data.unread && !readAll ? ` · ${data.unread}` : ""}
              </Link>
            ))}
          </nav>
          {data.items.length === 0 ? (
            <div className="mt-4 rounded-[18px] border border-line bg-white px-5 py-12 text-center">
              <p className="font-bold">Belum ada notifikasi</p>
              <p className="mt-1 text-sm text-muted">Kabar pembayaran dan pengiriman pesananmu muncul di sini.</p>
            </div>
          ) : (
            [...groups].map(([g, items]) => (
              <section key={g} aria-label={g} className="mt-4 overflow-hidden rounded-[18px] border border-line bg-white">
                <h2 className="label-mono border-b border-line px-5 py-3 text-muted">{g}</h2>
                <ul className="divide-y divide-line">
                  {items.map((n) => {
                    const unread = !n.read_at && !readAll;
                    const [icon, cls] = ICON[n.tone];
                    return (
                      <li key={n.id} className={cn(unread && "bg-[#faf8ff]")}>
                        <button type="button" onClick={() => open(n)} className="flex w-full gap-4 px-5 py-4 text-left hover:bg-bg">
                          <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-xl font-mono text-[14px] font-bold", cls)}>{icon}</span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-start gap-2">
                              <span className="flex-1 font-bold">{n.title}</span>
                              <span className="num text-[13px] text-muted">{when(n.created_at)}</span>
                              {unread ? <span className="mt-1 size-2 shrink-0 rounded-full bg-purple" aria-label="Belum dibaca" /> : <span className="w-2" />}
                            </span>
                            <span className="mt-0.5 block text-[14px] leading-relaxed text-muted">{n.body}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
          <div className="mt-4 lg:hidden"><Prefs data={data} /></div>
        </div>
        <aside className="hidden space-y-5 lg:block">
          <Prefs data={data} />
          <section className="rounded-[18px] bg-purple-dark p-5 text-white">
            <h2 className="text-[17px] font-bold">Tidak dapat notifikasi?</h2>
            <p className="mt-1.5 text-[15px] text-white/80">Pastikan nomor WhatsApp di profil aktif. Admin juga bisa dihubungi langsung.</p>
            <a href={waFrosmart("Halo Frosmart, saya tidak menerima notifikasi pesanan.")}
              target="_blank" rel="noopener noreferrer" className="mt-4 flex h-12 items-center justify-center rounded-[11px] bg-wa-dark font-bold">Chat 0838-7935-7540</a>
          </section>
        </aside>
      </div>
    </>
  );
}
