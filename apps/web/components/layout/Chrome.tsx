"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, ChevronLeft, House, LayoutGrid, Package, ShoppingCart, User } from "lucide-react";
import { cn, phoneDisplay, FROSMART_WA } from "@frosmart/ui";
import { cartCount, useCart } from "@/lib/cart";
import { SearchBox } from "./SearchBox";

export interface HeaderUser { name: string; unread?: number }

export function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1]![0] : "")).toUpperCase();
}

export function shortName(name: string) {
  const p = name.trim().split(/\s+/);
  return p.length > 1 ? `${p[0]} ${p[p.length - 1]![0]}.` : name;
}

/** Jumlah barang di keranjang tamu. Dirender setelah mount supaya tidak beda dengan HTML server. */
export function useCartCount() {
  const lines = useCart((s) => s.lines);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? cartCount(lines) : 0;
}

export function CartButton({ className }: { className?: string }) {
  const n = useCartCount();
  return (
    <Link href="/keranjang" className={cn("relative grid size-10 place-items-center rounded-full hover:bg-bg", className)} aria-label={`Keranjang, ${n} barang`}>
      <ShoppingCart size={21} aria-hidden />
      {n > 0 ? (
        <span className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-purple px-1 text-[11px] font-bold text-white">
          {n > 99 ? "99+" : n}
        </span>
      ) : null}
    </Link>
  );
}

export function BellButton({ count = 0 }: { count?: number }) {
  return (
    <Link href="/notifikasi" className="relative grid size-10 place-items-center rounded-full border border-line hover:bg-bg sm:border-line">
      <Bell size={20} aria-hidden />
      <span className="sr-only">{count ? `Notifikasi, ${count} belum dibaca` : "Notifikasi"}</span>
      {count ? <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-purple px-1 text-[11px] font-bold text-white">{count > 9 ? "9+" : count}</span> : null}
    </Link>
  );
}

const NAV = [
  { href: "/", label: "Belanja", match: (p: string) => p === "/" || p.startsWith("/p/") || p.startsWith("/dapur") || p.startsWith("/cari") },
  { href: "/kategori", label: "Kategori", match: (p: string) => p.startsWith("/kategori") },
  { href: "/pesanan", label: "Pesanan saya", match: (p: string) => p.startsWith("/pesanan") || /^\/bayar\/[^/]+\/status/.test(p) },
];

/** Header desktop (≥ 640 px). Varian "flow" (keranjang → bayar): tanpa kolom cari & lonceng. */
export function DesktopHeader({ user, variant }: { user: HeaderUser | null; variant?: "flow" }) {
  const path = usePathname();
  const flow = variant === "flow";
  return (
    <header className="sticky top-0 z-30 hidden border-b border-line bg-white sm:block">
      <div className="mx-auto flex h-[72px] max-w-[1280px] items-center gap-4 px-6 lg:gap-8 min-[1328px]:px-0">
        <Link href="/" aria-label="Frosmart, ke beranda" className="shrink-0">
          <Image src="/brand/logo-full.png" alt="Frosmart" width={161} height={40} priority className="h-8 w-auto lg:h-10" />
        </Link>
        <nav aria-label="Utama" className="flex shrink-0 items-center gap-4 lg:gap-6">
          {NAV.map((n) => {
            const active = n.match(path);
            return (
              <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                className={cn("whitespace-nowrap py-1 text-[15px] font-semibold", active ? "border-b-2 border-purple text-purple" : "text-ink hover:text-purple")}>
                {n.label}
              </Link>
            );
          })}
        </nav>
        {flow ? null : (
          <div className="min-w-0 max-w-[460px] flex-1">
            <SearchBox />
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {flow || !user ? null : <BellButton count={user.unread} />}
          {flow && (path === "/keranjang" || path.startsWith("/bayar")) ? null : <CartButton />}
          {user ? (
            <Link href="/akun" aria-label={`Akun ${user.name}`} className="ml-1 flex items-center gap-2.5 rounded-full p-1 hover:bg-bg lg:ml-2 lg:pr-2">
              <span className="grid size-9 place-items-center rounded-full bg-purple-soft text-sm font-bold text-purple">{initials(user.name)}</span>
              <span className="hidden whitespace-nowrap text-[15px] font-bold lg:inline">{shortName(user.name)}</span>
            </Link>
          ) : (
            <Link href="/masuk" className="ml-2 rounded-[11px] border border-ink/80 px-4 py-2 text-sm font-bold hover:bg-bg">Masuk</Link>
          )}
        </div>
      </div>
    </header>
  );
}

/** Header mobile halaman Belanja: logo, lonceng, keranjang, lalu kolom cari. */
export function MobileHomeHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-white px-4 pb-3 pt-3 sm:hidden">
      <div className="flex items-center justify-between">
        <Link href="/" aria-label="Frosmart, ke beranda">
          <Image src="/brand/logo-full.png" alt="Frosmart" width={129} height={32} priority className="h-8 w-auto" />
        </Link>
        <div className="flex items-center">
          <BellButton />
          <CartButton />
        </div>
      </div>
      <Link href="/cari" className="mt-3 flex h-11 items-center gap-2.5 rounded-full bg-[#f1f0ee] px-4 text-[15px] text-muted">
        <SearchIconSmall />Cari dimsum, bakso, udang…
      </Link>
    </header>
  );
}

function SearchIconSmall() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
  );
}

/** Header mobile dengan tombol kembali (halaman dalam). */
export function MobileBackHeader({ title, showCart, backHref, right }: { title: React.ReactNode; showCart?: boolean; backHref?: string; right?: React.ReactNode }) {
  const router = useRouter();
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-white px-2 sm:hidden">
      <button
        type="button"
        aria-label="Kembali"
        onClick={() => (backHref ? router.push(backHref) : window.history.length > 1 ? router.back() : router.push("/"))}
        className="grid size-10 place-items-center rounded-full hover:bg-bg"
      >
        <ChevronLeft size={22} aria-hidden />
      </button>
      <h1 className="min-w-0 flex-1 truncate text-[17px] font-bold">{title}</h1>
      {showCart ? <CartButton /> : null}
      {right}
    </header>
  );
}

const TABS = [
  { href: "/", label: "Belanja", icon: House, match: (p: string) => p === "/" || p.startsWith("/dapur") },
  { href: "/kategori", label: "Kategori", icon: LayoutGrid, match: (p: string) => p.startsWith("/kategori") },
  { href: "/pesanan", label: "Pesanan", icon: Package, match: (p: string) => p === "/pesanan" },
  { href: "/akun", label: "Akun", icon: User, match: (p: string) => p === "/akun" },
];

/** Tab bar bawah (mobile). Hanya di halaman utama; halaman dalam memakai header kembali. */
export function TabBar() {
  const path = usePathname();
  const show = path === "/" || path === "/akun" || path === "/pesanan" || path.startsWith("/kategori") || path.startsWith("/dapur/");
  if (!show) return null;
  return (
    <>
      <div className="h-[68px] sm:hidden" aria-hidden />
      <nav aria-label="Navigasi bawah" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] sm:hidden">
        {TABS.map((t) => {
          const active = t.match(path);
          const Icon = t.icon;
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
              className={cn("flex h-[68px] flex-col items-center justify-center gap-1 text-xs font-bold", active ? "text-purple" : "text-muted")}>
              <Icon size={22} aria-hidden />
              {t.label}
            </Link>
          );
        })}
      </nav>
    </>
  );
}

const FOOTER_LINKS = [
  { h: "Belanja", items: [{ href: "/#produk", l: "Semua produk" }, { href: "/kategori", l: "Kategori" }, { href: "/dapur", l: "Dapur mitra" }, { href: "/pesanan", l: "Pesanan saya" }] },
  { h: "Untuk UMKM", items: [{ href: "/mitra", l: "Jadi Mitra Penjual" }, { href: "/penjual/masuk", l: "Masuk portal penjual" }] },
  { h: "Info", items: [{ href: "/syarat", l: "Syarat & Ketentuan" }, { href: "/privasi", l: "Kebijakan Privasi" }] },
];

export function Footer() {
  return (
    <footer className="mt-16 hidden bg-ink text-white sm:block">
      <div className="mx-auto grid max-w-[1280px] grid-cols-2 gap-8 px-6 py-10 lg:grid-cols-[1.6fr_1fr_1fr_1fr] min-[1328px]:px-0">
        <div className="col-span-2 lg:col-span-1">
          <Image src="/brand/logo-full-white.png" alt="Frosmart" width={113} height={28} className="h-7 w-auto" />
          <p className="mt-3 max-w-[340px] text-sm leading-relaxed text-white/75">Marketplace frozen food dari UMKM lokal, dengan pengiriman berpendingin ke Jabodetabek. Pembayaran lewat transfer bank.</p>
          <a href={`https://wa.me/${FROSMART_WA}`} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm font-bold hover:underline">
            WhatsApp {phoneDisplay(FROSMART_WA)}
          </a>
        </div>
        {FOOTER_LINKS.map((g) => (
          <nav key={g.h} aria-label={g.h}>
            <p className="label-mono text-[11px] text-yellow">{g.h}</p>
            <ul className="mt-3 space-y-2 text-sm">
              {g.items.map((i) => <li key={i.href}><Link href={i.href} className="text-white/80 hover:text-white hover:underline">{i.l}</Link></li>)}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}
