import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cache } from "react";
import { Rating, ValueOr, rupiah } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { ProductGrid } from "@/components/product/ProductCard";
import { AvailabilityNote, BuyBox, Gallery, ShippingEstimate, StickyBuyBar } from "@/components/product/detail";
import { ReviewsCard } from "@/components/product/reviews";
import { apiGet } from "@/lib/api-server";
import type { ProductDetail } from "@/lib/types";

const getProduct = cache((slug: string) => apiGet<ProductDetail>(`/products/${encodeURIComponent(slug)}`));

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await getProduct((await params).slug);
  return { title: p.name, description: p.description.slice(0, 160) };
}

function soldLabel(n: number) {
  if (n >= 100) return `${Math.floor(n / 10) * 10}+ terjual`;
  return n > 0 ? `${n} terjual` : "";
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = await getProduct((await params).slug);
  const k = p.kitchen;
  const net = [p.net_weight, p.contents ? `isi ${p.contents}` : ""].filter(Boolean).join(" · ");
  const unit = p.net_weight ? `/ pak ${p.net_weight}` : "/ pak";
  const sold = soldLabel(p.sold_count);

  const specs = (
    <dl className="divide-y divide-line rounded-2xl border border-line bg-white px-4 sm:px-5">
      {net ? <Row label="Berat bersih" value={net} /> : null}
      <Row label="Suhu simpan" value={[p.storage_temp, p.shelf_life ? `tahan ${p.shelf_life}` : ""].filter(Boolean).join(", ")} />
      <Row label="Sertifikat" value={
        <span className="inline-flex flex-wrap items-center gap-1">
          {p.halal ? <>Halal <ValueOr value={p.halal_no} placeholder="[NO. HALAL]" /> ·</> : null} PIRT <ValueOr value={p.pirt_no} placeholder="[NO. PIRT]" />
        </span>
      } />
      <Row label="Jemput dari dapur" value={`${k.pickup.days_long}, ${k.pickup.time} · ${k.city}`} />
    </dl>
  );

  const about = (
    <section className="space-y-0 divide-y divide-line rounded-2xl border border-line bg-white px-5 sm:px-6">
      {[["Deskripsi", p.description], ["Komposisi", p.ingredients], ["Cara masak", p.cooking_guide], ["Cara simpan saat tiba", p.storage_guide]]
        .filter(([, v]) => v)
        .map(([t, v]) => (
          <div key={t} className="py-4 sm:py-5">
            <h2 className="font-bold">{t}</h2>
            <p className="mt-1 text-[15px] leading-relaxed text-ink/85">{v}</p>
          </div>
        ))}
    </section>
  );

  return (
    <>
      <MobileBackHeader title={p.name} showCart />
      <div className="mx-auto max-w-[1280px] sm:px-6 sm:pt-6 min-[1328px]:px-0">
        <nav aria-label="Breadcrumb" className="mb-5 hidden text-sm sm:block">
          <Link href="/" className="font-bold text-purple hover:underline">Belanja</Link>
          <span className="text-muted"> / </span>
          <Link href={`/kategori/${p.category.slug}`} className="font-bold text-purple hover:underline">{p.category.name}</Link>
          <span className="text-muted"> / {p.name}</span>
        </nav>

        <div className="sm:grid sm:grid-cols-[1.1fr_1fr] sm:gap-10">
          <Gallery p={p} />

          <div className="space-y-4 px-4 pt-4 sm:space-y-5 sm:px-0 sm:pt-0">
            <div className="hidden items-center gap-3 sm:flex">
              <KitchenThumb src={k.image} size={36} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold">{k.name}</p>
                <p className="text-xs text-muted">{k.city} · mitra sejak {k.since}</p>
              </div>
              <Link href={`/dapur/${k.slug}`} className="text-sm font-bold text-purple hover:underline">Lihat dapur</Link>
            </div>

            {/* Mobile: harga dulu, lalu nama */}
            <p className="sm:hidden"><span className="text-[28px] font-extrabold">{rupiah(p.price)}</span> <span className="text-sm text-muted">{unit}</span></p>
            <div>
              <h1 className="font-heading text-[22px] leading-tight sm:text-[40px] sm:leading-[1.05]">{p.name}</h1>
              {p.rating_count > 0 || sold ? (
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm text-muted">
                  {p.rating_count > 0 ? <Rating value={p.rating_avg} /> : null}
                  {p.rating_count > 0 ? <span>· {p.rating_count} ulasan</span> : null}
                  {sold ? <span>· {sold}</span> : null}
                </p>
              ) : null}
            </div>
            <p className="hidden sm:block">
              <span className="text-[40px] font-extrabold tracking-tight">{rupiah(p.price)}</span>{" "}
              <span className="text-[15px] text-muted">{unit}{p.price_per_pcs ? ` · ${rupiah(p.price_per_pcs)} per pcs` : ""}</span>
            </p>

            <div className="hidden sm:block">{specs}</div>
            <div className="hidden sm:block"><BuyBox p={p} /></div>
            <div className="sm:hidden"><AvailabilityNote p={p} /></div>
            <ShippingEstimate p={p} />

            {/* Mobile: kartu dapur, spesifikasi */}
            <Link href={`/dapur/${k.slug}`} className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3 sm:hidden">
              <KitchenThumb src={k.image} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{k.name}</span>
                <span className="block text-sm text-muted">{k.city} · jemput {k.pickup.days_short} {k.pickup.time}</span>
              </span>
              <span className="text-sm font-bold text-purple">Lihat</span>
            </Link>
            <div className="sm:hidden">{specs}</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 px-4 sm:mt-8 sm:grid-cols-[1.25fr_1fr] sm:gap-6 sm:px-0">
          {about}
          <ReviewsCard title="Ulasan pembeli" summary={p.reviews} allHref={`/ulasan?product=${p.slug}`} hideTitleOnMobile />
        </div>

        {p.more_from_kitchen.length > 0 ? (
          <section className="mt-6 px-4 sm:mt-10 sm:px-0" aria-labelledby="lain-h">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="lain-h" className="text-[17px] font-bold sm:text-xl">
                <span className="sm:hidden">Lainnya dari dapur ini</span>
                <span className="hidden sm:inline">Produk lain dari {k.name}</span>
              </h2>
              <Link href={`/dapur/${k.slug}`} className="hidden font-bold text-purple hover:underline sm:inline">Lihat semua {k.product_count}</Link>
            </div>
            <ProductGrid items={p.more_from_kitchen} className="max-sm:[&>*:nth-child(n+3)]:hidden" />
          </section>
        ) : null}
      </div>
      <StickyBuyBar p={p} />
    </>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="py-3 sm:grid sm:grid-cols-[162px_1fr] sm:py-3.5">
      <dt className="text-sm text-muted sm:text-[15px]">{label}</dt>
      <dd className="text-[15px]">{value}</dd>
    </div>
  );
}

function KitchenThumb({ src, size }: { src: string; size: number }) {
  return (
    <span className="relative shrink-0 overflow-hidden rounded-lg bg-line" style={{ width: size, height: size }}>
      {src ? <Image src={src} alt="" fill sizes={`${size}px`} className="object-cover" /> : null}
    </span>
  );
}
