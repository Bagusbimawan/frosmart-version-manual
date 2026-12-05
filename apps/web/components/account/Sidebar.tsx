"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn, waLink, FROSMART_WA, useToast } from "@frosmart/ui";
import { initials } from "@/components/layout/Chrome";
import { useCart } from "@/lib/cart";
import { api } from "@/lib/api-client";
import type { Me } from "@/lib/types";

const help = waLink(FROSMART_WA, "Halo Frosmart, saya butuh bantuan.");

export function useLogout() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    logout: async () => {
      setBusy(true);
      try {
        await api("/auth/logout", { method: "POST" });
        useCart.getState().clear();
        router.replace("/");
        router.refresh();
      } catch {
        toast({ tone: "error", title: "Gagal keluar", description: "Coba lagi." });
        setBusy(false);
      }
    },
  };
}

/** Akun--*.jpg: kartu profil + menu (desktop). */
export function AccountSidebar({ me }: { me: Me }) {
  const path = usePathname();
  const { logout, busy } = useLogout();
  const items = [
    { href: "/akun/profil", label: "Profil", active: path === "/akun" || path === "/akun/profil" },
    { href: "/akun/alamat", label: "Buku alamat", active: path === "/akun/alamat" },
    { href: "/akun/ulasan", label: "Ulasan saya", active: path === "/akun/ulasan", badge: me.counts.ulasan },
    { href: "/pesanan", label: "Pesanan saya", active: false },
    { href: "/notifikasi", label: "Notifikasi", active: false },
  ];
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-white p-4">
        <span className="grid size-12 place-items-center rounded-full bg-purple-soft font-bold text-purple" aria-hidden>{initials(me.name)}</span>
        <div className="min-w-0">
          <p className="truncate font-bold">{me.name}</p>
          <p className="text-xs text-muted">Pembeli sejak {me.member_since}</p>
        </div>
      </div>
      <nav aria-label="Menu akun" className="rounded-2xl border border-line bg-white p-2">
        <ul>
          {items.map((i) => (
            <li key={i.href}>
              <Link href={i.href} aria-current={i.active ? "page" : undefined}
                className={cn("flex items-center rounded-xl px-3 py-2.5 text-[15px] font-semibold", i.active ? "bg-purple-soft text-purple" : "hover:bg-bg")}>
                <span className="flex-1">{i.label}</span>
                {i.badge ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-yellow px-1.5 text-xs font-bold text-ink">{i.badge}</span> : null}
              </Link>
            </li>
          ))}
          <li><a href={help} target="_blank" rel="noopener noreferrer" className="flex rounded-xl px-3 py-2.5 text-[15px] font-semibold hover:bg-bg">Bantuan (WhatsApp)</a></li>
        </ul>
        <div className="mt-1 border-t border-line pt-1">
          <button type="button" onClick={logout} disabled={busy} className="w-full rounded-xl px-3 py-2.5 text-left text-[15px] font-bold text-danger hover:bg-danger-soft">Keluar</button>
        </div>
      </nav>
    </div>
  );
}

/** Akun-M--menu.jpg */
export function MobileAccountMenu({ me }: { me: Me }) {
  const { logout, busy } = useLogout();
  const stats = [
    { n: me.counts.belum_bayar, l: "Belum bayar", c: "text-warn", href: "/pesanan?tab=belum_bayar" },
    { n: me.counts.dicek_admin, l: "Dicek admin", c: "text-purple", href: "/pesanan?tab=dicek_admin" },
    { n: me.counts.dikirim, l: "Dikirim", c: "text-ice-ink", href: "/pesanan?tab=dikirim" },
    { n: me.counts.ulasan, l: "Ulasan", c: "text-yellow-ink", href: "/akun/ulasan" },
  ];
  const menu = [
    { href: "/akun/profil", l: "Profil & keamanan" },
    { href: "/akun/alamat", l: "Buku alamat" },
    { href: "/akun/ulasan", l: "Ulasan saya" },
    { href: "/pesanan", l: "Pesanan saya" },
    { href: "/notifikasi", l: "Notifikasi" },
  ];
  return (
    <div className="sm:hidden">
      <header className="bg-purple-dark px-[18px] pb-12 pt-6 text-white">
        <div className="flex items-center gap-3.5">
          <span className="grid size-14 place-items-center rounded-full bg-purple-soft text-xl font-bold text-purple" aria-hidden>{initials(me.name)}</span>
          <div>
            <h1 className="text-xl font-bold">{me.name}</h1>
            <p className="text-sm text-white/75">{me.phone_masked}</p>
          </div>
        </div>
      </header>
      <div className="-mt-8 space-y-3 px-4">
        <ul className="grid grid-cols-4 rounded-2xl border border-line bg-white py-3">
          {stats.map((s) => (
            <li key={s.l}>
              <Link href={s.href} className="flex flex-col items-center">
                <span className={cn("text-xl font-bold", s.c)}>{s.n}</span>
                <span className="text-xs font-semibold">{s.l}</span>
              </Link>
            </li>
          ))}
        </ul>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
          {menu.map((m) => (
            <li key={m.href}>
              <Link href={m.href} className="flex items-center px-4 py-3.5 text-[16px] font-semibold">
                <span className="flex-1">{m.l}</span><ChevronRight size={16} className="text-muted" aria-hidden />
              </Link>
            </li>
          ))}
          <li>
            <a href={help} target="_blank" rel="noopener noreferrer" className="flex items-center px-4 py-3.5 text-[16px] font-semibold">
              <span className="flex-1">Bantuan lewat WhatsApp</span><ChevronRight size={16} className="text-muted" aria-hidden />
            </a>
          </li>
        </ul>
        <button type="button" onClick={logout} disabled={busy} className="h-12 w-full rounded-2xl border border-danger/40 bg-white font-bold text-danger">Keluar</button>
        <p className="label-mono py-2 text-center text-muted">Frosmart · v{process.env.NEXT_PUBLIC_APP_VERSION}</p>
      </div>
    </div>
  );
}
