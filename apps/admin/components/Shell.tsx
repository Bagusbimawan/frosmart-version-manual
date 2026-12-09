"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { SessionExpired, cn, useToast } from "@frosmart/ui";
import { api, SESSION_EVENT } from "@/lib/api-client";
import type { AdminMe, Badges, Permission } from "@/lib/types";
import { withBase } from "@/lib/base-path";

type BadgeKey = keyof Badges;
interface NavItem { href: string; label: string; perm: Permission; badge?: BadgeKey; urgent?: boolean; match?: (p: string) => boolean }

export const NAV: { group?: string; items: NavItem[] }[] = [
  { items: [
    { href: "/", label: "Dashboard", perm: "dashboard", match: (p) => p === "/" },
    { href: "/laporan", label: "Laporan", perm: "dashboard" },
  ] },
  { group: "Operasional", items: [
    { href: "/verifikasi", label: "Verifikasi pembayaran", perm: "verify_payment", badge: "verify", urgent: true },
    { href: "/pesanan", label: "Pesanan & pengiriman", perm: "shipments", badge: "orders" },
    { href: "/komplain", label: "Komplain & refund", perm: "complaints", badge: "complaints", urgent: true },
  ] },
  { group: "Katalog & mitra", items: [
    { href: "/produk", label: "Produk", perm: "products", match: (p) => p.startsWith("/produk") && !p.startsWith("/produk/pengajuan") },
    { href: "/produk/pengajuan", label: "Persetujuan produk", perm: "products", badge: "submissions" },
    { href: "/kategori", label: "Kategori", perm: "products" },
    { href: "/dapur", label: "Dapur mitra", perm: "kitchens", badge: "kitchens" },
    { href: "/pencairan", label: "Pencairan dapur", perm: "payouts", badge: "payout_requests", urgent: true },
  ] },
  { group: "Pembeli", items: [
    { href: "/pembeli", label: "Pembeli & ulasan", perm: "buyers_reviews", badge: "reviews", match: (p) => p.startsWith("/pembeli") || p.startsWith("/ulasan") },
  ] },
  { group: "Pengaturan", items: [
    { href: "/pengiriman", label: "Ongkir, area & jadwal", perm: "shipping_config" },
    { href: "/rekening", label: "Rekening bank", perm: "bank_settings" },
    { href: "/notifikasi", label: "Notifikasi otomatis", perm: "bank_settings" },
    { href: "/akun-admin", label: "Akun admin", perm: "admin_accounts" },
  ] },
];

const MeCtx = createContext<AdminMe | null>(null);
export function useMe() {
  const me = useContext(MeCtx);
  if (!me) throw new Error("useMe di luar <Shell>");
  return me;
}

export function useBadges() {
  return useQuery({
    queryKey: ["badges"], refetchInterval: 30_000, staleTime: 10_000,
    queryFn: async () => { const b = await api<Badges>("/badges"); return { ...b, kitchens: b.applications + (b.kitchen_profiles ?? 0) }; },
  }).data;
}

const isActive = (n: NavItem, p: string) => (n.match ? n.match(p) : p === n.href || p.startsWith(n.href + "/"));

export function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1]![0] : p[0]?.[1] ?? "")).toUpperCase();
}

export function useLogout() {
  const router = useRouter();
  const toast = useToast();
  return async () => {
    try {
      await api("/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch {
      toast({ tone: "error", title: "Gagal keluar", description: "Coba lagi." });
    }
  };
}

function Badge({ n, urgent }: { n: number; urgent?: boolean }) {
  if (!n) return null;
  return (
    <span className={cn("grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold", urgent ? "bg-yellow text-ink" : "bg-white/15 text-white")}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

function Sidebar({ me }: { me: AdminMe }) {
  const path = usePathname();
  const badges = useBadges();
  const logout = useLogout();
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[240px] flex-col bg-ink text-white lg:flex">
      <div className="px-[22px] pb-4 pt-5">
        <Link href="/" aria-label="Dashboard admin">
          <Image src={withBase("/brand/logo-full-white.png")} alt="Frosmart" width={129} height={32} priority className="h-8 w-auto" />
        </Link>
        <p className="label-mono mt-1.5 text-yellow">Admin</p>
      </div>
      <nav aria-label="Menu admin" className="flex-1 overflow-y-auto px-3.5 pb-4">
        {NAV.map((g, gi) => {
          const items = g.items.filter((i) => me.permissions.includes(i.perm));
          if (!items.length) return null;
          return (
            <div key={gi} className={gi ? "mt-4" : ""}>
              {g.group ? <p className="label-mono mb-1.5 px-3 text-[10.5px] text-white/65">{g.group}</p> : null}
              <ul className="space-y-0.5">
                {items.map((n) => {
                  const active = isActive(n, path);
                  return (
                    <li key={n.href}>
                      <Link href={n.href} aria-current={active ? "page" : undefined}
                        className={cn("flex h-[38px] items-center justify-between gap-2 rounded-[10px] px-3 text-[15px]",
                          active ? "bg-white/12 font-bold" : "text-white/85 hover:bg-white/6")}>
                        {n.label}
                        {n.badge && badges ? <Badge n={badges[n.badge]} urgent={n.urgent} /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="mx-3.5 flex items-center gap-3 border-t border-white/12 px-2 py-4">
        <span className="grid size-[34px] shrink-0 place-items-center rounded-full bg-purple text-[13px] font-bold">{initials(me.name)}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold">{me.name}</p>
          <p className="truncate text-[13px] text-white/60">{me.role_label} · v{process.env.NEXT_PUBLIC_APP_VERSION}</p>
        </div>
        <button type="button" onClick={logout} className="rounded-lg px-2 py-1 text-sm font-semibold text-white/80 hover:bg-white/10">Keluar</button>
      </div>
    </aside>
  );
}

/** Halaman detail mobile yang punya bar aksi sendiri di bawah (tanpa bottom nav). */
const OWN_ACTION_BAR = [/^\/verifikasi\/[^/]+$/, /^\/pesanan\/[^/]+\/kiriman\/\d+$/];

/** Bottom nav mobile: Beranda, Verifikasi, Pesanan, Lainnya (menu yang tidak diizinkan diganti). */
function BottomNav({ me }: { me: AdminMe }) {
  const path = usePathname();
  const hidden = OWN_ACTION_BAR.some((r) => r.test(path));
  const badges = useBadges();
  const all = NAV.flatMap((g) => g.items).filter((i) => me.permissions.includes(i.perm));
  const first: NavItem = { href: "/", label: "Beranda", perm: "dashboard", match: (p) => p === "/" };
  const preferred = ["/verifikasi", "/pesanan", "/produk", "/dapur"];
  const middle = preferred.map((h) => all.find((i) => i.href === h)).filter(Boolean).slice(0, 2) as NavItem[];
  const items: NavItem[] = [first, ...middle.map((m) => ({ ...m, label: m.label.split(" ")[0]! })),
    { href: "/lainnya", label: "Lainnya", perm: "dashboard", match: (p) => p === "/lainnya" || !["/", ...middle.map((m) => m.href)].some((h) => (h === "/" ? p === "/" : p.startsWith(h))) }];
  if (hidden) return null;
  return (
    <nav aria-label="Menu admin" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      {items.map((n) => {
        const active = isActive(n, path);
        const count = n.badge && badges ? badges[n.badge] : 0;
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
            className={cn("relative flex h-[58px] flex-col items-center justify-end pb-2.5 text-[13px] font-bold", active ? "text-purple" : "text-ink/75")}>
            {active ? <span aria-hidden className="absolute top-0 h-[3px] w-10 rounded-b bg-purple" /> : null}
            {count ? <span className="absolute top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-yellow px-1 text-[11px] font-bold text-ink">{count}</span> : null}
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Header gelap mobile: judul + tombol kembali (atau logo di beranda). */
export function MobileTop({ title, back, right }: { title?: React.ReactNode; back?: string; right?: React.ReactNode }) {
  const router = useRouter();
  const logout = useLogout();
  return (
    <header className="sticky top-0 z-20 flex h-[58px] items-center gap-2 bg-ink px-3 text-white lg:hidden">
      {back ? (
        <button type="button" aria-label="Kembali" onClick={() => (window.history.length > 1 ? router.back() : router.push(back))} className="grid size-10 place-items-center rounded-full hover:bg-white/10">
          <ChevronLeft size={22} aria-hidden />
        </button>
      ) : (
        <Link href="/" aria-label="Beranda admin" className="px-1"><Image src={withBase("/brand/logo-full-white.png")} alt="Frosmart" width={105} height={26} className="h-[26px] w-auto" /></Link>
      )}
      {title ? <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">{title}</h1> : <span className="flex-1" />}
      {right ?? (back ? null : <button type="button" onClick={logout} className="px-2 text-[15px] font-semibold">Keluar</button>)}
    </header>
  );
}

function SessionGuard() {
  const [expired, setExpired] = useState(false);
  const path = usePathname();
  useEffect(() => {
    const on = () => setExpired(true);
    window.addEventListener(SESSION_EVENT, on);
    return () => window.removeEventListener(SESSION_EVENT, on);
  }, []);
  return <SessionExpired open={expired} onLogin={() => { window.location.href = withBase(`/login?next=${encodeURIComponent(path)}`); }} />;
}

export function Shell({ me, children }: { me: AdminMe; children: React.ReactNode }) {
  return (
    <MeCtx.Provider value={me}>
      <a href="#konten" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold">Lewati ke konten</a>
      <Sidebar me={me} />
      <main id="konten" className="min-h-dvh pb-24 lg:pb-10 lg:pl-[240px]">{children}</main>
      <BottomNav me={me} />
      <SessionGuard />
    </MeCtx.Provider>
  );
}
