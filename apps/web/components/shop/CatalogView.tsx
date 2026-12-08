import { MobileHomeHeader } from "@/components/layout/Chrome";
import { apiGet } from "@/lib/api-server";
import { toQuery, type Filters } from "@/lib/filters";
import type { Home, ProductList } from "@/lib/types";
import { ActiveChips, FilterSidebar, MobileFilter, SortSelect } from "./filters";
import { ProductResults } from "./ProductResults";
import { CategoryChips, CategoryTiles, Hero, KitchenStrip, SellerBand, WhyFrosmart } from "./sections";

const PER_PAGE = 8;

/** Belanja (/) dan Kategori (/kategori/[slug]) — Belanja.jpg, Belanja-M--tutup/buka.jpg. */
export async function CatalogView({ filters, category }: { filters: Filters; category?: string }) {
  const q = toQuery(filters);
  const [home, list, all] = await Promise.all([
    apiGet<Home>("/catalog/home"),
    apiGet<ProductList>(`/products?${toQuery(filters, { per_page: PER_PAGE })}`),
    apiGet<ProductList>("/products?per_page=1"),
  ]);
  const cat = category ? home.categories.find((c) => c.slug === category) : undefined;
  const title = cat ? cat.name : "Semua produk";
  const notes = [filters.halal && "halal", filters.in_stock && "tersedia", filters.pickup_today && "jemput hari ini"].filter(Boolean).join(", ");

  return (
    <>
      <MobileHomeHeader />
      <div className="mx-auto max-w-[1280px] space-y-5 px-4 pt-4 sm:space-y-6 sm:px-6 sm:pt-6 min-[1328px]:px-0">
        {!category ? <Hero /> : null}
        <CategoryTiles categories={home.categories} total={all.total} active={category} />
        <CategoryChips categories={home.categories} active={category} />

        <div className="sm:grid sm:grid-cols-[288px_1fr] sm:gap-6">
          <FilterSidebar filters={filters} facets={list.facets} forcedCategory={category} />
          <section id="produk" aria-labelledby="hasil-h" className="min-w-0 scroll-mt-[136px] sm:scroll-mt-24">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:mb-4">
              <h2 id="hasil-h" className="min-w-0 text-[17px] font-bold sm:text-xl">
                {title}
                <span className="font-normal text-muted"> · <span className="sm:hidden">{list.total}</span><span className="hidden text-[15px] sm:inline">{list.total} produk{notes ? ` · ${notes}` : ""}</span></span>
              </h2>
              <div className="ml-auto flex items-center gap-2">
                <div className="sm:hidden"><SortSelect filters={filters} forcedCategory={category} compact /></div>
                <div className="hidden sm:block"><SortSelect filters={filters} forcedCategory={category} /></div>
                <MobileFilter filters={filters} facets={list.facets} forcedCategory={category} />
              </div>
            </div>
            <ActiveChips filters={filters} facets={list.facets} forcedCategory={category} />
            <ProductResults key={q} initial={list} query={toQuery(filters)} />
          </section>
        </div>

        {!category ? (
          <>
            <WhyFrosmart verificationHours={home.verification_hours} />
            <KitchenStrip kitchens={home.kitchens} />
            <SellerBand />
          </>
        ) : <div className="hidden sm:block"><KitchenStrip kitchens={home.kitchens} /></div>}
      </div>
    </>
  );
}
