import { CatalogView } from "@/components/shop/CatalogView";
import { parseFilters, type SP } from "@/lib/filters";

export default async function BelanjaPage({ searchParams }: { searchParams: Promise<SP> }) {
  return <CatalogView filters={parseFilters(await searchParams)} />;
}
