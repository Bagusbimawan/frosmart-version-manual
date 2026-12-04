import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cache } from "react";
import { Chip, FROSMART_WA, Rating, cn, waLink } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { ReviewsCard } from "@/components/product/reviews";
import { KitchenSort } from "@/components/shop/KitchenSort";
import { ProductResults } from "@/components/shop/ProductResults";
import { apiGet } from "@/lib/api-server";
import type { SP } from "@/lib/filters";
import type { KitchenDetail, ProductList } from "@/lib/types";

const getKitchen = cache((slug: string) => apiGet<KitchenDetail>(`/kitchens/${encodeURIComponent(slug)}`));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const k = await getKitchen((await params).slug);
  return { title: k.name, description: k.short_story || k.story.slice(0, 160) };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function DapurPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<SP> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const k = await getKitchen(slug);
  const category = one(sp.category);
  const sort = one(sp.sort) || "terlaris";
  const q = new URLSearchParams({ kitchen: k.slug, sort, ...(category ? { category } : {}) }).toString();
  const list = await apiGet<ProductList>(`/products?${q}&per_page=8`);
  const ask = waLink(FROSMART_WA, `Halo Frosmart, saya mau tanya produk dari ${k.name}.`);
  const certs = [k.has_halal && "Halal", k.labels.some((l) => l.startsWith("PIRT")) && "PIRT"].filter(Boolean).join(" · ");
  const stats = [
    { l: "Lokasi", v: k.area || k.city },
    { l: "Jadwal jemput", v: `${k.pickup.days_long}, ${k.pickup.time}` },
    { l: "Mitra sejak", v: k.since || "—" },
    { l: "Pesanan selesai", v: k.completed_orders >= 10 ? `${Math.floor(k.completed_orders / 10) * 10}+` : String(k.completed_orders) },
  ];
  const base = `/dapur/${k.slug}`;
  const chipHref = (c?: string) => {
    const p = new URLSearchParams(sort !== "terlaris" ? { sort } : {});
    if (c) p.set("category", c);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const chip = (on: boolean) => cn("shrink-0 rounded-full border px-4 py-2 text-sm font-bold", on ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink/40");
  const ratingLine = (
    <span className="flex flex-wrap items-center gap-1.5 text-sm">
      <Rating value={k.rating_avg} />
      <span className="opacity-80">· {k.review_count} ulasan{certs ? ` · ${certs}` : ""}</span>
    </span>
  );

  return (
    <>
      <MobileBackHeader title="Dapur mitra" />
      <div className="mx-auto max-w-[1280px] sm:px-6 sm:pt-6 min-[1328px]:px-0">
        <nav aria-label="Breadcrumb" className="mb-5 hidden text-sm sm:block">
          <Link href="/" className="font-bold text-purple hover:underline">Belanja</Link><span className="text-muted"> / Dapur mitra</span>
        </nav>

        {/* Banner */}
        <section className="relative overflow-hidden sm:h-[250px] sm:rounded-[18px]">
          <div className="relative h-[130px] sm:absolute sm:inset-0 sm:h-auto">
            {k.image ? <Image src={k.image} alt="" fill priority sizes="1280px" className="object-cover blur-[2px] sm:scale-105" /> : null}
            <div className="absolute inset-0 bg-purple-dark/45 sm:bg-gradient-to-r sm:from-purple-dark/90 sm:via-purple-dark/60 sm:to-purple-dark/30" />
          </div>
          <div className="relative -mt-11 px-4 sm:absolute sm:inset-x-7 sm:bottom-7 sm:mt-0 sm:flex sm:items-end sm:gap-5 sm:px-0">
            <span className="relative block size-[88px] overflow-hidden rounded-2xl border-[3px] border-white bg-line sm:size-[112px]">
              {k.image ? <Image src={k.image} alt={k.name} fill sizes="112px" className="object-cover" /> : null}
            </span>
            <div className="mt-3 flex-1 sm:mt-0 sm:text-white">
              <p className="label-mono hidden text-yellow sm:block">Dapur mitra</p>
              <h1 className="font-heading text-[26px] leading-tight sm:text-[40px]">{k.name}</h1>
              <div className="mt-1 text-muted sm:text-white">{ratingLine}</div>
            </div>
            <a href={ask} target="_blank" rel="noopener noreferrer" className="hidden rounded-xl bg-white px-5 py-3 font-bold text-ink hover:bg-bg sm:block">Tanya lewat admin</a>
          </div>
        </section>

        <div className="space-y-5 px-4 pt-3 sm:space-y-6 sm:px-0 sm:pt-6">
          {k.short_story ? <p className="text-[15px] leading-relaxed text-ink/80 sm:hidden">{k.short_story}</p> : null}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            {stats.map((s) => (
              <div key={s.l} className="rounded-2xl border border-line bg-white px-4 py-3">
                <dt className="text-[13px] text-muted">{s.l}</dt>
                <dd className="font-bold">{s.v}</dd>
              </div>
            ))}
          </dl>

          <section aria-labelledby="produk-h">
            <div className="mb-3 hidden items-center justify-between sm:flex">
              <h2 id="produk-h" className="text-xl font-bold">Produk ({k.product_count})</h2>
              <KitchenSort value={sort} />
            </div>
            <nav aria-label="Kategori produk dapur" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
              <Link href={chipHref()} className={chip(!category)} aria-current={!category ? "page" : undefined}>Semua · {k.product_count}</Link>
              {k.category_counts.map((c) => (
                <Link key={c.key} href={chipHref(c.key)} className={chip(category === c.key)} aria-current={category === c.key ? "page" : undefined}>
                  {c.label.replace(" & olahan", "")} · {c.count}
                </Link>
              ))}
            </nav>
            <ProductResults key={q} initial={list} query={q} />
          </section>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_1.1fr] sm:items-start sm:gap-6">
            <section className="hidden rounded-2xl border border-line bg-white p-6 sm:block" aria-labelledby="tentang-h">
              <h2 id="tentang-h" className="text-[17px] font-bold">Tentang dapur</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-ink/85">{k.story}</p>
              {k.labels.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {k.labels.map((l) => <Chip key={l} tone={l === "Halal" ? "success" : l.startsWith("Freezer") ? "ice" : "purple"} className="px-3 py-1.5 text-[13px]">{l}</Chip>)}
                </div>
              ) : null}
              <p className="mt-4 border-t border-line pt-3 text-sm text-muted">Pertanyaan soal produk dijawab tim Frosmart lewat WhatsApp dan diteruskan ke dapur bila perlu.</p>
            </section>
            <ReviewsCard title="Ulasan untuk dapur ini" summary={k.reviews} allHref={`/ulasan?kitchen=${k.slug}`} hideTitleOnMobile />
          </div>

          <a href={ask} target="_blank" rel="noopener noreferrer"
            className="flex h-12 items-center justify-center rounded-xl bg-wa-dark font-bold text-white sm:hidden">Tanya produk lewat admin</a>
        </div>
      </div>
    </>
  );
}
