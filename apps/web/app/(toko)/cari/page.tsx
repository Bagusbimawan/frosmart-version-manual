import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cn } from "@frosmart/ui";
import { ProductGrid } from "@/components/product/ProductCard";
import { MobileSearch } from "@/components/search/MobileSearch";
import { RequestProduct } from "@/components/search/RequestProduct";
import { KitchenSort } from "@/components/shop/KitchenSort";
import { ProductResults } from "@/components/shop/ProductResults";
import { apiGet } from "@/lib/api-server";
import type { SP } from "@/lib/filters";
import type { KitchenCard, ProductList, Suggest } from "@/lib/types";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const q = one((await searchParams).q);
  return { title: q ? `Hasil untuk “${q}”` : "Cari" };
}

export default async function CariPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = one(sp.q).trim();
  const category = one(sp.category);
  const sort = one(sp.sort) || "relevan";

  if (!q) {
    const suggest = await apiGet<Suggest>("/search/suggest?q=");
    return (
      <MobileSearch initialQuery="">
        <div className="mx-auto hidden max-w-[1280px] px-6 pt-8 sm:block min-[1328px]:px-0">
          <h1 className="font-heading text-[34px]">Cari produk</h1>
          <p className="mt-1 text-muted">Ketik nama produk di kolom cari, atau pilih yang populer minggu ini.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {suggest.popular.map((p) => <Link key={p} href={`/cari?q=${encodeURIComponent(p)}`} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold hover:border-ink/40">{p}</Link>)}
          </div>
        </div>
      </MobileSearch>
    );
  }

  const params = new URLSearchParams({ q, ...(category ? { category } : {}), ...(sort !== "relevan" ? { sort } : {}) });
  const [list, all] = await Promise.all([
    apiGet<ProductList>(`/products?${params}&per_page=8`),
    category ? apiGet<ProductList>(`/products?q=${encodeURIComponent(q)}&per_page=1`) : Promise.resolve(null),
  ]);
  const totalAll = all?.total ?? list.total;
  const kitchenCount = (all ?? list).facets.kitchen.filter((k) => k.count > 0).length;
  const cats = (all ?? list).facets.category.filter((c) => c.count > 0);
  const chipHref = (c?: string) => `/cari?${new URLSearchParams({ q, ...(c ? { category: c } : {}), ...(sort !== "relevan" ? { sort } : {}) })}`;
  const chip = (on: boolean) => cn("shrink-0 rounded-full border px-4 py-2 text-sm font-bold", on ? "border-ink bg-ink text-white" : "border-line bg-white hover:border-ink/40");

  let content: React.ReactNode;
  if (totalAll === 0) {
    const [suggest, popular] = await Promise.all([
      apiGet<Suggest>(`/search/suggest?q=`),
      apiGet<ProductList>(`/products?sort=terlaris&in_stock=1&per_page=4`),
    ]);
    const alts = suggest.popular.filter((p) => p !== q.toLowerCase()).slice(0, 3);
    content = (
      <div className="space-y-6 px-4 py-4 sm:px-0 sm:py-0">
        <section className="rounded-[18px] border border-line bg-white p-6 text-center sm:flex sm:items-center sm:gap-12 sm:px-12 sm:py-12 sm:text-left">
          <div aria-hidden className="relative mx-auto mb-4 h-[90px] w-[120px] sm:mx-0 sm:mb-0 sm:h-[140px] sm:w-[175px] sm:shrink-0">
            <span className="absolute inset-0 hidden -rotate-6 rounded-xl bg-ice sm:block" />
            <span className="absolute inset-0 grid -rotate-3 place-items-center rounded-xl border border-dashed border-[#cfcbd8] bg-paper font-mono text-xs font-semibold text-muted sm:rotate-2 sm:text-sm">0 HASIL</span>
          </div>
          <div className="flex-1">
            <h1 className="font-heading text-[24px] leading-tight sm:text-[32px]">Belum ada “{q}”</h1>
            <p className="mt-2 text-[15px] text-muted">
              <span className="sm:hidden">Coba kata lain, atau minta produk ini dan kami teruskan ke dapur mitra.</span>
              <span className="hidden sm:inline">Belum ada dapur mitra yang menjual produk ini. Coba kata yang lebih umum, cek ejaan, atau minta produknya — kami teruskan ke dapur mitra.</span>
            </p>
            <div className="mt-4 hidden sm:block">
              {alts.length ? <div className="mb-4 flex flex-wrap gap-2">{alts.map((a) => <Link key={a} href={`/cari?q=${encodeURIComponent(a)}`} className="rounded-full bg-purple-soft px-3 py-1.5 text-sm font-bold text-purple hover:bg-purple/15">{a}</Link>)}</div> : null}
              <RequestProduct keyword={q} />
            </div>
            <div className="mt-4 space-y-3 sm:hidden">
              <RequestProduct keyword={q} compact />
              {alts.length ? <div className="flex flex-wrap justify-center gap-2">{alts.slice(0, 2).map((a) => <Link key={a} href={`/cari?q=${encodeURIComponent(a)}`} className="rounded-full bg-purple-soft px-3 py-1.5 text-sm font-bold text-purple">{a}</Link>)}</div> : null}
            </div>
          </div>
        </section>
        <section aria-labelledby="suka-h">
          <h2 id="suka-h" className="mb-3 text-[17px] font-bold sm:text-xl">Mungkin kamu suka</h2>
          <ProductGrid items={popular.items} className="max-sm:[&>*:nth-child(n+3)]:hidden" />
        </section>
      </div>
    );
  } else {
    let match: { k: KitchenCard; n: number } | null = null;
    const topKitchen = [...(all ?? list).facets.kitchen].sort((a, b) => b.count - a.count)[0];
    if (topKitchen && topKitchen.count >= 2) {
      const { items } = await apiGet<{ items: KitchenCard[] }>("/kitchens");
      const k = items.find((x) => x.slug === topKitchen.key);
      if (k) match = { k, n: topKitchen.count };
    }
    content = (
      <div className="px-4 py-4 sm:px-0 sm:py-0">
        <h1 className="font-heading text-[19px] sm:text-[34px]">Hasil untuk “{q}”</h1>
        <p className="text-[13px] text-muted sm:text-[15px]">{totalAll} produk dari {kitchenCount} dapur</p>
        <div className="mt-3 flex items-center justify-between gap-3 sm:mt-5">
          <nav aria-label="Saring kategori" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
            <Link href={chipHref()} className={chip(!category)} aria-current={!category ? "page" : undefined}>Semua · {totalAll}</Link>
            {cats.map((c) => <Link key={c.key} href={chipHref(c.key)} className={chip(category === c.key)} aria-current={category === c.key ? "page" : undefined}>{c.label.replace(" & olahan", "")} · {c.count}</Link>)}
          </nav>
          <div className="hidden sm:block"><KitchenSort value={sort} withRelevance /></div>
        </div>
        <div className="mt-4">
          <ProductResults key={params.toString()} initial={list} query={params.toString()} />
        </div>
        {match ? (
          <Link href={`/dapur/${match.k.slug}`} className="mt-5 hidden items-center gap-3.5 rounded-2xl border border-line bg-white px-5 py-4 hover:border-ink/30 sm:flex">
            <span className="relative size-12 shrink-0 overflow-hidden rounded-lg bg-line">{match.k.image ? <Image src={match.k.image} alt="" fill sizes="48px" className="object-cover" /> : null}</span>
            <span className="flex-1"><span className="block font-bold">Dapur yang cocok: {match.k.name}</span><span className="block text-sm text-muted">{match.n} produk {q} · {match.k.city}</span></span>
            <span className="font-bold text-purple">Lihat dapur</span>
          </Link>
        ) : null}
      </div>
    );
  }

  return (
    <MobileSearch initialQuery={q}>
      <div className="mx-auto max-w-[1280px] sm:px-6 sm:pt-8 min-[1328px]:px-0">{content}</div>
    </MobileSearch>
  );
}
