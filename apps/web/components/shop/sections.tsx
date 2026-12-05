import Image from "next/image";
import Link from "next/link";
import { cn } from "@frosmart/ui";
import type { Category, KitchenCard } from "@/lib/types";

/** Hero Belanja.jpg (desktop) / Belanja-M (mobile). */
export function Hero() {
  return (
    <section className="overflow-hidden rounded-[18px] sm:grid sm:grid-cols-[1.35fr_1fr] sm:bg-purple-dark">
      {/* Mobile: foto + teks di atasnya */}
      <div className="relative h-[170px] sm:hidden">
        <Image src="/img/banner-coldchain.jpg" alt="Tas berpendingin berisi frozen food dan ice gel" fill priority sizes="100vw" className="object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-purple-dark/85 via-purple-dark/30 to-transparent" />
        <div className="absolute inset-x-4 bottom-4 text-white">
          <p className="label-mono text-yellow">Dikirim tetap beku</p>
          <h1 className="font-heading mt-1 text-[26px] leading-[1.05]">Frozen food dari dapur rumahan</h1>
        </div>
      </div>
      {/* Desktop */}
      <div className="hidden flex-col justify-center px-9 py-10 text-white sm:flex">
        <p className="label-mono text-yellow">Belanja frozen food UMKM</p>
        <h1 className="font-heading mt-3 text-[40px] leading-[1.02] lg:text-[44px]">Pilih dari dapur rumahan,<br />sampai tetap beku.</h1>
        <p className="mt-4 max-w-[470px] text-[15px] leading-relaxed text-white/85">
          Tiap dapur dikirim terpisah dengan box berpendingin. Bayar lewat transfer bank, dicek manual oleh tim Frosmart.
        </p>
      </div>
      <div className="relative hidden min-h-[238px] sm:block">
        <Image src="/img/banner-coldchain.jpg" alt="Tas berpendingin berisi frozen food dan ice gel" fill priority sizes="40vw" className="object-cover" />
      </div>
    </section>
  );
}

export function InfoStrip({ verificationHours }: { verificationHours: string }) {
  const items = [
    { t: "Dikirim beku", d: "Box berpendingin + ice gel" },
    { t: "Suhu dicatat", d: "Saat jemput & saat tiba" },
    { t: "Bayar transfer", d: `Dicek admin ${verificationHours.replace(/\s*WIB$/, "").replace(/\s/g, "")}`, desktopOnly: true },
    { t: "Area layanan", d: "Jabodetabek" },
  ];
  return (
    <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] min-[400px]:mx-0 min-[400px]:grid min-[400px]:grid-cols-3 min-[400px]:overflow-visible min-[400px]:px-0 sm:grid-cols-4 sm:gap-4">
      {items.map((i) => (
        <li key={i.t} className={cn("w-[150px] shrink-0 rounded-xl bg-ice px-3 py-2.5 text-ice-ink min-[400px]:w-auto sm:px-3.5 sm:py-3", i.desktopOnly && "hidden sm:block")}>
          <p className="text-[13px] font-bold sm:text-sm">{i.t}</p>
          <p className="text-xs leading-snug sm:text-[13px]">{i.d}</p>
        </li>
      ))}
    </ul>
  );
}

/** Kategori: desktop = kartu foto + "Semua produk"; mobile = foto bulat-kotak bergulir. */
export function CategoryTiles({ categories, total, active }: { categories: Category[]; total: number; active?: string }) {
  return (
    <section aria-labelledby="kategori-h">
      <h2 id="kategori-h" className="mb-3 text-xl font-bold max-sm:sr-only">Kategori</h2>
      {/* Mobile */}
      <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:hidden">
        {categories.map((c) => (
          <li key={c.slug} className="w-[74px] shrink-0">
            <Link href={`/kategori/${c.slug}`} className="block text-center">
              <span className={cn("relative block aspect-square overflow-hidden rounded-2xl bg-line", active === c.slug && "ring-2 ring-purple ring-offset-2")}>
                {c.image ? <Image src={c.image} alt="" fill sizes="74px" className="object-cover" /> : null}
              </span>
              <span className="mt-1.5 block text-[13px] font-semibold leading-tight">{c.name}</span>
            </Link>
          </li>
        ))}
      </ul>
      {/* Desktop */}
      <ul className="-mx-1.5 hidden gap-3 overflow-x-auto p-1.5 [scrollbar-width:thin] sm:flex">
        <li className="w-[150px] shrink-0">
          <Link href="/" aria-current={!active ? "page" : undefined} className="flex h-[146px] flex-col justify-end rounded-2xl bg-ink p-3.5 text-white">
            <span className="label-mono text-[10px] text-yellow">Semua</span>
            <span className="font-bold">Semua produk</span>
            <span className="text-xs text-white/70">{total} produk</span>
          </Link>
        </li>
        {categories.map((c) => (
          <li key={c.slug} className="w-[150px] shrink-0">
            <Link href={`/kategori/${c.slug}`} aria-current={active === c.slug ? "page" : undefined}
              className={cn("relative flex h-[146px] items-end overflow-hidden rounded-2xl bg-line p-3.5", active === c.slug && "ring-2 ring-purple ring-offset-2")}>
              {c.image ? <Image src={c.image} alt="" fill sizes="200px" className="object-cover" /> : null}
              <span className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
              <span className="relative font-bold text-white">{c.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Chip kategori mobile (Semua, Dimsum, Bakso, …). */
export function CategoryChips({ categories, active }: { categories: Category[]; active?: string }) {
  const short = (n: string) => n.replace(" & olahan", "");
  return (
    <nav aria-label="Kategori" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:hidden">
      <Link href="/" aria-current={!active ? "page" : undefined}
        className={cn("shrink-0 rounded-full border px-4 py-2 text-sm font-bold", !active ? "border-ink bg-ink text-white" : "border-line bg-white")}>
        Semua
      </Link>
      {categories.map((c) => (
        <Link key={c.slug} href={`/kategori/${c.slug}`} aria-current={active === c.slug ? "page" : undefined}
          className={cn("shrink-0 rounded-full border px-4 py-2 text-sm font-bold", active === c.slug ? "border-ink bg-ink text-white" : "border-line bg-white")}>
          {short(c.name)}
        </Link>
      ))}
    </nav>
  );
}

export function KitchenStrip({ kitchens }: { kitchens: KitchenCard[] }) {
  if (kitchens.length === 0) return null;
  return (
    <section aria-labelledby="dapur-h" className="mt-10">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="dapur-h" className="text-xl font-bold">Dapur mitra</h2>
        <Link href="/dapur" className="text-sm font-bold text-purple hover:underline">Semua dapur</Link>
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        {kitchens.slice(0, 3).map((k) => (
          <li key={k.slug} className="min-w-0">
            <Link href={`/dapur/${k.slug}`} className="flex items-center gap-3.5 rounded-2xl border border-line bg-white p-4 hover:border-ink/30">
              <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-line">
                {k.image ? <Image src={k.image} alt="" fill sizes="56px" className="object-cover" /> : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{k.name}</span>
                <span className="block truncate text-sm text-muted">
                  {k.city} · {k.product_count} produk · {k.pickup.days_short.includes("–") ? `jemput ${k.pickup.days_short}` : k.pickup.days_short}
                </span>
              </span>
              <span className="text-sm font-bold text-purple">Lihat</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
