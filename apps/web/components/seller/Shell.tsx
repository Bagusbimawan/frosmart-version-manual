"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { House, Package, Store, User, Wallet } from "lucide-react";
import { cn } from "@frosmart/ui";

const NAV = [
  { href: "/penjual", label: "Beranda", icon: House, match: (p: string) => p === "/penjual" },
  { href: "/penjual/pesanan", label: "Pesanan", icon: Package, match: (p: string) => p.startsWith("/penjual/pesanan") },
  { href: "/penjual/produk", label: "Produk", icon: Store, match: (p: string) => p.startsWith("/penjual/produk") },
  { href: "/penjual/pencairan", label: "Pencairan", icon: Wallet, match: (p: string) => p.startsWith("/penjual/pencairan") },
  { href: "/penjual/akun", label: "Akun", icon: User, match: (p: string) => p.startsWith("/penjual/akun") },
];

/** Kerangka portal penjual: header + nav atas (desktop), tab bar bawah (HP). */
export function SellerShell({ kitchenName, badge, children }: { kitchenName: string; badge?: number; children: React.ReactNode }) {
  const path = usePathname();
  return (
    <div className="min-h-dvh bg-bg">
      <a href="#konten" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold">
        Lewati ke konten
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-[1120px] items-center gap-3 px-4 sm:h-[68px] sm:px-6">
          <Link href="/penjual" aria-label="Portal penjual Frosmart, ke beranda" className="flex shrink-0 items-center gap-2">
            <Image src="/brand/logo-full.png" alt="Frosmart" width={129} height={32} priority className="h-7 w-auto sm:h-8" />
            <span className="rounded-full bg-purple-soft px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-purple">Penjual</span>
          </Link>
          <nav aria-label="Portal penjual" className="ml-4 hidden items-center gap-1 md:flex">
            {NAV.map((n) => {
              const active = n.match(path);
              return (
                <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
                  className={cn("relative rounded-lg px-3 py-2 text-[15px] font-semibold", active ? "bg-purple-soft text-purple" : "text-ink hover:bg-bg")}>
                  {n.label}
                  {n.href === "/penjual/pesanan" && badge ? <span className="ml-1.5 rounded-full bg-purple px-1.5 py-0.5 text-[11px] font-bold text-white">{badge}</span> : null}
                </Link>
              );
            })}
          </nav>
          <p className="ml-auto min-w-0 truncate text-right text-sm font-bold text-muted">{kitchenName}</p>
        </div>
      </header>
      <main id="konten" className="mx-auto max-w-[1120px] px-4 pb-28 pt-5 sm:px-6 sm:pt-7 md:pb-12">{children}</main>
      <nav aria-label="Navigasi bawah" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.map((n) => {
          const active = n.match(path);
          const Icon = n.icon;
          return (
            <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
              className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-bold", active ? "text-purple" : "text-muted")}>
              <Icon size={21} aria-hidden />
              {n.label}
              {n.href === "/penjual/pesanan" && badge ? (
                <span className="absolute left-1/2 top-2 ml-2 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-purple px-1 text-[10px] text-white">
                  {badge > 9 ? "9+" : badge}<span className="sr-only"> perlu disiapkan</span>
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Judul halaman portal penjual. */
export function SellerTitle({ title, sub, action }: { title: string; sub?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-heading text-[28px] leading-tight sm:text-[34px]">{title}</h1>
        {sub ? <p className="mt-1 text-[15px] text-muted">{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}
