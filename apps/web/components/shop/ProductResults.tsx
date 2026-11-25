"use client";

import { useState } from "react";
import { Button, Empty, useToast } from "@frosmart/ui";
import { ProductGrid } from "@/components/product/ProductCard";
import { api, ApiError } from "@/lib/api-client";
import type { ProductCard, ProductList } from "@/lib/types";

/** Grid + "Muat 8 produk lagi" (desktop) / "Muat lebih banyak" (mobile). */
export function ProductResults({ initial, query, emptyAction }: { initial: ProductList; query: string; emptyAction?: React.ReactNode }) {
  const [items, setItems] = useState<ProductCard[]>(initial.items);
  const [page, setPage] = useState(initial.page);
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const per = initial.per_page;
  const left = initial.total - items.length;

  if (initial.total === 0) {
    return (
      <Empty className="rounded-2xl border border-line bg-white" title="Tidak ada produk yang cocok"
        description="Coba kurangi filter atau ganti kata kunci." action={emptyAction} />
    );
  }

  const more = async () => {
    setLoading(true);
    try {
      const next = await api<ProductList>(`/products?${query}${query ? "&" : ""}page=${page + 1}&per_page=${per}`);
      setItems((xs) => [...xs, ...next.items.filter((n) => !xs.some((x) => x.id === n.id))]);
      setPage(next.page);
    } catch (e) {
      toast({ tone: "error", title: "Gagal memuat produk", description: e instanceof ApiError ? e.message : "Coba lagi.", action: { label: "Coba lagi", onClick: more } });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <ProductGrid items={items} />
      {left > 0 ? (
        <div className="mt-6 flex flex-col items-center gap-2">
          <Button variant="outline" size="lg" onClick={more} loading={loading} className="max-sm:w-full">
            <span className="hidden sm:inline">Muat {Math.min(per, left)} produk lagi</span>
            <span className="sm:hidden">Muat lebih banyak</span>
          </Button>
          <p className="hidden text-sm text-muted sm:block" aria-live="polite">Menampilkan {items.length} dari {initial.total}</p>
        </div>
      ) : null}
    </>
  );
}
