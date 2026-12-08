import Image from "next/image";
import Link from "next/link";
import { Camera, ShieldCheck, Snowflake, Thermometer } from "lucide-react";
import { cn, FROSMART_WA, phoneDisplay } from "@frosmart/ui";
import type { Category, KitchenCard } from "@/lib/types";

/** Hero beranda: posisi Frosmart sebagai marketplace frozen food UMKM. CTA utama untuk pembeli, CTA kedua untuk calon penjual. */
export function Hero() {
  return (
    <section aria-labelledby="hero-h" className="overflow-hidden rounded-[18px] bg-purple-dark text-white sm:grid sm:grid-cols-[1.35fr_1fr]">
      <div className="relative h-[150px] sm:order-2 sm:h-auto sm:min-h-[300px]">
        <Image src="/img/hero-dimsum.jpg" alt="Dimsum beku dari dapur UMKM di dalam keranjang kukus" fill priority sizes="(min-width: 640px) 40vw, 100vw" className="object-cover" />
      </div>
      <div className="flex flex-col justify-center px-5 py-5 sm:order-1 sm:px-9 sm:py-10">
        <p className="label-mono text-yellow">Belanja frozen food online</p>
        <h1 id="hero-h" className="font-heading mt-2 text-[28px] leading-[1.04] sm:mt-3 sm:text-[38px] lg:text-[46px]">Marketplace Frozen Food dari UMKM Lokal</h1>
        <p className="mt-3 max-w-[520px] text-[14.5px] leading-relaxed text-white/85 sm:mt-4 sm:text-[15.5px]">
          Belanja dimsum, bakso, ayam, seafood, dan berbagai makanan beku favoritmu dari UMKM lokal. Nikmati pengalaman belanja praktis dengan pengiriman yang menjaga produk tetap beku hingga sampai di rumah.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
          <a href="#produk" className="inline-flex h-12 items-center rounded-xl bg-yellow px-6 text-[15px] font-bold text-ink hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-yellow">
            Jelajahi Produk
          </a>
          <Link href="/mitra" className="text-[14.5px] font-bold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">
            Jadi Mitra Penjual
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Keunggulan pengiriman beku + info kepercayaan. Hanya proses yang memang berjalan di versi ini (log suhu, foto serah terima, komplain). */
export function WhyFrosmart({ verificationHours }: { verificationHours: string }) {
  const perks = [
    { icon: Snowflake, t: "Dikemas berpendingin", d: "Setiap kiriman memakai box berpendingin dan ice gel." },
    { icon: Thermometer, t: "Suhu dicatat", d: "Suhu dicek saat dijemput dari dapur dan saat tiba, terlihat di halaman pesanan." },
    { icon: Camera, t: "Foto serah terima", d: "Foto paket saat diserahkan ke kurir ikut tercatat di pesananmu." },
    { icon: ShieldCheck, t: "Komplain jelas", d: "Produk rusak atau tidak beku? Laporkan dari halaman pesanan, tim Frosmart meninjaunya." },
  ];
  const facts = [
    { t: "Pembayaran", d: `Transfer bank, dicek tim Frosmart${verificationHours ? ` (${verificationHours})` : ""}` },
    { t: "Area kirim", d: "Jabodetabek" },
    { t: "Ongkir", d: "Dihitung per dapur saat checkout" },
    { t: "Bantuan", d: <a href={`https://wa.me/${FROSMART_WA}`} target="_blank" rel="noopener noreferrer" className="font-bold text-purple hover:underline">WhatsApp {phoneDisplay(FROSMART_WA)}</a> },
  ];
  return (
    <section aria-labelledby="kenapa-h" className="mt-10 rounded-[18px] bg-ice p-5 text-ice-ink sm:p-8">
      <p className="label-mono">Kenapa belanja di Frosmart</p>
      <h2 id="kenapa-h" className="font-heading mt-1.5 text-[24px] leading-tight text-ink sm:text-[30px]">Sampai di rumah tetap beku</h2>
      <ul className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {perks.map((p) => (
          <li key={p.t} className="rounded-2xl bg-white p-4">
            <p.icon className="size-5 text-purple" aria-hidden />
            <p className="mt-2 font-bold text-ink">{p.t}</p>
            <p className="mt-1 text-sm leading-snug text-muted">{p.d}</p>
          </li>
        ))}
      </ul>
      <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-3 border-t border-ice-ink/15 pt-5 text-sm min-[480px]:grid-cols-2 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.t} className="min-w-0">
            <dt className="label-mono text-[11px]">{f.t}</dt>
            <dd className="mt-0.5 text-ink">{f.d}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Jalur penjual dipisah di bawah katalog supaya tidak bersaing dengan CTA belanja. */
export function SellerBand() {
  return (
    <section aria-labelledby="jual-h" className="mt-10 flex flex-col gap-4 rounded-[18px] border border-line bg-paper p-5 sm:flex-row sm:items-center sm:p-7">
      <div className="min-w-0 flex-1">
        <p className="label-mono text-muted">Untuk UMKM</p>
        <h2 id="jual-h" className="mt-1 text-[20px] font-bold leading-tight sm:text-[22px]">Punya usaha frozen food rumahan?</h2>
        <p className="mt-1.5 max-w-[620px] text-[15px] text-muted">Jual produkmu di Frosmart. Pembayaran pembeli, penjemputan berpendingin, dan layanan pembeli diurus tim Frosmart.</p>
      </div>
      <Link href="/mitra" className="inline-flex h-12 shrink-0 items-center justify-center rounded-xl border border-ink/80 px-5 text-[15px] font-bold hover:bg-bg">
        Jadi Mitra Penjual
      </Link>
    </section>
  );
}

/** Kategori: desktop = kartu foto + "Semua produk"; mobile = foto bulat-kotak bergulir. */
export function CategoryTiles({ categories, total, active }: { categories: Category[]; total: number; active?: string }) {
  if (categories.length === 0) return null;
  return (
    <section aria-labelledby="kategori-h">
      {active ? (
        <h2 id="kategori-h" className="mb-3 text-xl font-bold max-sm:sr-only">Kategori</h2>
      ) : (
        <div className="mb-3 flex items-end justify-between gap-3 sm:mb-4">
          <div className="min-w-0">
            <h2 id="kategori-h" className="font-heading text-[22px] leading-tight sm:text-[28px]">Temukan Frozen Food Favoritmu</h2>
            <p className="mt-1 text-[14.5px] text-muted sm:text-[15px]">Berbagai pilihan makanan beku untuk kebutuhan rumah tangga.</p>
          </div>
          <Link href="/kategori" className="shrink-0 text-sm font-bold text-purple hover:underline">Semua kategori</Link>
        </div>
      )}
      {/* Mobile */}
      <ul className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:hidden">
        {categories.map((c) => (
          <li key={c.slug} className="w-[74px] shrink-0">
            <Link href={`/kategori/${c.slug}`} className="block text-center">
              <span className={cn("relative block aspect-square overflow-hidden rounded-2xl bg-purple-soft", active === c.slug && "ring-2 ring-purple ring-offset-2")}>
                {c.image ? <Image src={c.image} alt="" fill sizes="74px" className="object-cover" /> : <Snowflake className="absolute inset-0 m-auto size-6 text-purple/60" aria-hidden />}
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
              className={cn("relative flex h-[146px] items-end overflow-hidden rounded-2xl bg-purple-soft p-3.5", active === c.slug && "ring-2 ring-purple ring-offset-2")}>
              {c.image ? (
                <>
                  <Image src={c.image} alt="" fill sizes="200px" className="object-cover" />
                  <span className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
                </>
              ) : <Snowflake className="absolute right-3.5 top-3.5 size-6 text-purple/50" aria-hidden />}
              <span className={cn("relative font-bold", c.image ? "text-white" : "text-purple-dark")}>{c.name}</span>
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
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="dapur-h" className="text-xl font-bold">Dari dapur UMKM lokal</h2>
          <p className="mt-0.5 text-[14.5px] text-muted">Setiap produk dibuat oleh dapur mitra Frosmart. Lihat asal produk di halaman dapurnya.</p>
        </div>
        <Link href="/dapur" className="shrink-0 text-sm font-bold text-purple hover:underline">Semua dapur</Link>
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
