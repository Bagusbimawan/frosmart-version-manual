import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogView } from "@/components/shop/CatalogView";
import { apiGet } from "@/lib/api-server";
import { parseFilters, type SP } from "@/lib/filters";
import type { Category } from "@/lib/types";

async function category(slug: string) {
  const { items } = await apiGet<{ items: Category[] }>("/categories");
  return items.find((c) => c.slug === slug);
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const c = await category((await params).slug);
  return { title: c ? `${c.name} beku` : "Kategori" };
}

export default async function KategoriPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<SP> }) {
  const { slug } = await params;
  if (!(await category(slug))) notFound();
  return <CatalogView filters={parseFilters(await searchParams, slug)} category={slug} />;
}
