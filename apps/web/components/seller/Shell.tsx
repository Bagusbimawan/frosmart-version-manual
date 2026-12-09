"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { FROSMART_WA, cn, waLink } from "@frosmart/ui";
import { api } from "@/lib/api-client";

type BadgeKey = "orders" | "products" | "complaints";
const NAV: { href: string; label: string; badge?: BadgeKey; match: (p: string) => boolean }[] = [
  { href: "/penjual", label: "Beranda", match: (p) => p === "/penjual" },
  { href: "/penjual/pesanan", label: "Pesanan masuk", badge: "orders", match: (p) => p.startsWith("/penjual/pesanan") },
  { href: "/penjual/produk", label: "Produk & stok", badge: "products", match: (p) => p.startsWith("/penjual/produk") },
  { href: "/penjual/pencairan", label: "Pencairan & laporan", match: (p) => p.startsWith("/penjual/pencairan") },
  { href: "/penjual/komplain", label: "Komplain & ulasan", badge: "complaints", match: (p) => p.startsWith("/penjual/komplain") },
  { href: "/penjual/profil", label: "Profil dapur", match: (p) => p.startsWith("/penjual/profil") },
];
// HP: 4 tab (Penjual-*-M.jpg). Komplain & Profil dibuka dari Beranda.
const TABS: { href: string; label: string; badge?: BadgeKey; match: (p: string) => boolean }[] = [
  { href: "/penjual", label: "Beranda", match: (p) => p === "/penjual" || p.startsWith("/penjual/komplain") || p.startsWith("/penjual/profil") },
  { href: "/penjual/pesanan", label: "Pesanan", badge: "orders", match: (p) => p.startsWith("/penjual/pesanan") },
  { href: "/penjual/produk", label: "Stok", match: (p) => p.startsWith("/penjual/produk") },
  { href: "/penjual/pencairan", label: "Uang", match: (p) => p.startsWith("/penjual/pencairan") },
];
const TITLES: [string, string][] = [
  ["/penjual/pesanan", "Pesanan masuk"], ["/penjual/produk/baru", "Ajukan produk"], ["/penjual/produk", "Produk & stok"],
  ["/penjual/pencairan", "Pencairan & laporan"], ["/penjual/komplain", "Komplain & ulasan"], ["/penjual/profil", "Profil dapur"],
];

export interface ShellInfo {
  kitchenName: string; city: string; status: string; image: string; memberName: string;
  badges: Record<BadgeKey, number>;
}

const STATUS: Record<string, string> = { aktif: "Aktif", uji_kirim: "Uji kirim", nonaktif: "Nonaktif" };

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

function Badge({ n, label }: { n: number; label: string }) {
  if (!n) return null;
  return (
    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-yellow px-1.5 font-mono text-[11px] font-semibold text-ink">
      {n > 9 ? "9+" : n}<span className="sr-only"> {label}</span>
    </span>
  );
}

/** Kerangka portal penjual: sidebar (desktop), header + tab bar bawah 4 menu (HP). */
export function SellerShell({ info, children }: { info: ShellInfo; children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const chat = waLink(FROSMART_WA, `Halo admin Frosmart, saya dari ${info.kitchenName}.`);
  const title = TITLES.find(([p]) => path.startsWith(p))?.[1];
  const logout = async () => {
    setBusy(true);
    await api("/kitchen/auth/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/penjual/masuk");
    router.refresh();
  };
  return (
    <div className="min-h-dvh bg-admin-bg lg:flex print:bg-white">
      <a href="#konten" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold">
        Lewati ke konten
      </a>

      {/* Desktop: sidebar */}
      <aside className="sticky top-0 hidden h-dvh print:!hidden w-[275px] shrink-0 flex-col border-r border-line bg-white px-4 pb-5 pt-6 lg:flex">
        <Link href="/penjual" aria-label="Portal penjual Frosmart, ke beranda" className="px-2">
          <Image src="/brand/logo-full.png" alt="Frosmart" width={145} height={36} priority className="h-8 w-auto" />
          <span className="label-mono mt-2 block text-[11px] tracking-[.18em] text-purple">MITRA DAPUR</span>
        </Link>
        <div className="mt-5 flex items-center gap-3 rounded-2xl bg-admin-bg p-3">
          <span className="relative size-11 shrink-0 overflow-hidden rounded-xl bg-line">
            {/* eslint-disable-next-line @next/next/no-img-element -- foto publik dari storage */}
            {info.image ? <img src={info.image} alt="" className="absolute inset-0 size-full object-cover" /> : null}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-bold">{info.kitchenName}</span>
            <span className="block text-[13px] text-muted">{info.city} · {STATUS[info.status] ?? info.status}</span>
          </span>
        </div>
        <nav aria-label="Portal penjual" className="mt-4">
          <ul className="space-y-1">
            {NAV.map((n) => {
              const active = n.match(path);
              return (
                <li key={n.href}>
                  <Link href={n.href} aria-current={active ? "page" : undefined}
                    className={cn("flex h-11 items-center justify-between rounded-xl px-3 text-[16px] font-semibold",
                      active ? "bg-purple-soft text-purple" : "text-ink hover:bg-admin-bg")}>
                    {n.label}
                    {n.badge ? <Badge n={info.badges[n.badge]} label="perlu dicek" /> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="mt-auto border-t border-line pt-4">
          <a href={chat} target="_blank" rel="noopener noreferrer"
            className="flex h-12 items-center justify-center rounded-xl bg-wa font-bold text-white hover:brightness-95">Chat admin Frosmart</a>
          <div className="mt-3 flex items-center gap-3 px-1">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-purple-dark text-xs font-bold text-white">{initials(info.memberName)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{info.memberName}</span>
              <span className="block text-xs text-muted">Pemilik dapur</span>
            </span>
            <button type="button" onClick={() => void logout()} disabled={busy} className="text-sm font-semibold text-muted underline hover:text-ink">Keluar</button>
          </div>
          <p className="label-mono mt-3 text-center text-[11px] text-muted">Portal penjual · v{process.env.NEXT_PUBLIC_APP_VERSION}</p>
        </div>
      </aside>

      {/* HP: header */}
      <header className="sticky top-0 z-30 flex h-[60px] print:hidden items-center gap-3 border-b border-line bg-white px-4 lg:hidden">
        <Link href="/penjual" aria-label="Portal penjual Frosmart, ke beranda" className="shrink-0">
          <Image src="/brand/logo-full.png" alt="Frosmart" width={129} height={32} priority className="h-7 w-auto" />
        </Link>
        {title ? <p className="min-w-0 truncate text-[17px] font-bold">{title}</p> : null}
        <a href={chat} target="_blank" rel="noopener noreferrer" className="ml-auto shrink-0 text-[15px] font-bold text-purple underline">Chat admin</a>
      </header>

      <main id="konten" className="min-w-0 flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-9 lg:pb-12 lg:pt-8">
        <div className="mx-auto max-w-[1290px]">{children}</div>
      </main>

      <nav aria-label="Navigasi bawah" className="print:hidden fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {TABS.map((n) => {
          const active = n.match(path);
          const count = n.badge ? info.badges[n.badge] : 0;
          return (
            <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined}
              className={cn("relative flex h-16 flex-col items-center justify-center text-[15px] font-bold", active ? "text-purple" : "text-muted")}>
              <span aria-hidden className={cn("mb-1.5 h-1 w-9 rounded-full", active ? "bg-purple" : "bg-transparent")} />
              {n.label}
              {count ? (
                <span className="absolute left-1/2 top-1.5 ml-3 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-yellow px-1 font-mono text-[11px] text-ink">
                  {count > 9 ? "9+" : count}<span className="sr-only"> perlu dikemas</span>
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Judul halaman portal penjual. Di HP judul sudah di header, jadi disembunyikan kecuali hideOnMobile=false. */
export function SellerTitle({ title, sub, action, crumb, showOnMobile }: {
  title: string; sub?: React.ReactNode; action?: React.ReactNode; crumb?: React.ReactNode; showOnMobile?: boolean;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3 lg:mb-6">
      <div className="min-w-0">
        {crumb ? <p className="mb-2 text-sm">{crumb}</p> : null}
        <h1 className={cn("font-heading text-[28px] leading-tight lg:text-[38px]", !showOnMobile && "max-lg:sr-only")}>{title}</h1>
        {sub ? <p className="mt-1 text-[15px] text-muted">{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** Kartu putih standar portal penjual. */
export function Panel({ title, action, children, className, id }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; id?: string }) {
  return (
    <section aria-labelledby={title && id ? id : undefined} className={cn("rounded-[18px] border border-line bg-white p-5 sm:p-6", className)}>
      {title ? (
        <div className="mb-2 flex items-center justify-between gap-3 border-b border-line pb-3">
          <h2 id={id} className="text-[18px] font-bold">{title}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Kotak INFO biru es (label mono). */
export function InfoNote({ label = "INFO", tone = "ice", children, className }: { label?: string; tone?: "ice" | "yellow"; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex gap-3 rounded-xl px-4 py-3 text-[14px]", tone === "ice" ? "bg-ice text-ice-ink" : "bg-yellow-soft text-ink", className)}>
      <span className="label-mono shrink-0 pt-0.5 text-[11px] font-semibold">{label}</span>
      <div>{children}</div>
    </div>
  );
}
