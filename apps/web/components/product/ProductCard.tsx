"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { cn, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { useCart } from "@/lib/cart";
import type { Badge, ProductCard as Card } from "@/lib/types";
import { useAdded } from "./added";

const badgeStyle: Record<Exclude<Badge, "">, { label: (stock: number, days?: number) => string; cls: string }> = {
  halal: { label: () => "Halal", cls: "bg-success-soft text-success" },
  baru: { label: () => "Baru", cls: "bg-purple-soft text-purple" },
  sisa: { label: (s) => `Sisa ${s}`, cls: "bg-warn-soft text-warn" },
  habis: { label: () => "Habis", cls: "bg-ink/70 text-white" },
  preorder: { label: (_s, d) => (d ? `Pre-order ±${d} hari` : "Pre-order"), cls: "bg-purple text-white" },
  libur: { label: () => "Dapur libur", cls: "bg-ink/70 text-white" },
  uji_kirim: { label: () => "Uji kirim", cls: "bg-yellow-soft text-yellow-ink" },
};

export function ProductBadge({ badge, stock, days, className }: { badge?: Badge; stock: number; days?: number; className?: string }) {
  if (!badge) return null;
  const b = badgeStyle[badge];
  return <span className={cn("rounded-full px-2.5 py-1 text-xs font-bold", b.cls, className)}>{b.label(stock, days)}</span>;
}

/** Tambah 1 ke keranjang tamu lalu tampilkan popover/sheet. */
export function useAddToCart() {
  const add = useCart((s) => s.add);
  const show = useAdded((s) => s.show);
  const toast = useToast();
  return (p: { id: string; slug: string; name: string; price: number; image: string; kitchen_slug: string; kitchen_name: string; max_per_order: number; stock: number }, qty: number) => {
    const before = useCart.getState().lines.find((l) => l.productId === p.id)?.qty ?? 0;
    const line = add({
      productId: p.id, slug: p.slug, name: p.name, price: p.price, image: p.image,
      kitchenSlug: p.kitchen_slug, kitchenName: p.kitchen_name, maxPerOrder: p.max_per_order, stock: p.stock,
    }, qty);
    const added = line.qty - before;
    if (added <= 0) {
      toast({ tone: "error", title: "Sudah mencapai batas", description: `Maksimal ${Math.min(p.max_per_order, p.stock)} per pesanan untuk produk ini.` });
      return;
    }
    show(line, added);
  };
}

function RemindButton({ name }: { name: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      disabled={done}
      onClick={async () => {
        try {
          await api("/product-requests", { method: "POST", body: { keyword: `Stok habis: ${name}` } });
          setDone(true);
          toast({ title: "Kami ingatkan saat stok ada", description: "Kabar dikirim admin lewat WhatsApp." });
        } catch (e) {
          toast({ tone: "error", title: "Gagal menyimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
        }
      }}
      className="h-10 w-full rounded-[10px] bg-[#efedf3] text-sm font-bold text-muted disabled:opacity-70"
    >
      {done ? "Akan diingatkan" : "Ingatkan saat ada"}
    </button>
  );
}

export function ProductCard({ p, priority }: { p: Card; priority?: boolean }) {
  const addToCart = useAddToCart();
  const off = p.badge === "libur";
  const pre = !off && p.stock <= 0 && !!p.preorder;
  const soldOut = off || (p.stock <= 0 && !pre);
  // Pre-order: batas keranjang = maks. per pesanan (kuota dicek server).
  const item = pre ? { ...p, stock: p.max_per_order } : p;
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-line bg-white">
      <Link href={`/p/${p.slug}`} className="relative block aspect-square bg-line" tabIndex={-1} aria-hidden>
        {p.image ? (
          <Image src={p.image} alt="" fill sizes="(max-width: 640px) 50vw, 300px" priority={priority}
            className={cn("object-cover", soldOut && "grayscale")} />
        ) : null}
        <ProductBadge badge={p.badge} stock={p.stock} days={p.preorder_days} className="absolute left-2.5 top-2.5" />
      </Link>
      <div className="flex flex-1 flex-col p-3 sm:p-3.5">
        <p className={cn("truncate text-xs", "text-muted")}>{p.kitchen_name}</p>
        <h3 className={cn("mt-0.5 line-clamp-2 min-h-[2.6em] text-[15px] font-bold leading-snug", soldOut && "text-muted")}>
          <Link href={`/p/${p.slug}`} className="hover:underline">{p.name}</Link>
        </h3>
        <p className="mt-2 truncate text-[13px] text-muted">{p.spec}</p>
        <p className={cn("mt-0.5 text-lg font-extrabold", soldOut && "text-muted")}>{rupiah(p.price)}</p>
        <div className="mt-2.5">
          {off ? (
            <span className="grid h-10 w-full place-items-center rounded-[10px] bg-[#efedf3] text-sm font-bold text-muted">Dapur libur</span>
          ) : soldOut ? (
            <RemindButton name={p.name} />
          ) : (
            <button type="button" onClick={() => addToCart(item, 1)} aria-label={`${pre ? "Pre-order" : "Tambah"} ${p.name} ke keranjang`}
              className="h-10 w-full rounded-[10px] border border-purple text-sm font-bold text-purple hover:bg-purple-soft">
              {pre ? "+ Pre-order" : "+ Keranjang"}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ items, className }: { items: Card[]; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4", className)}>
      {items.map((p, i) => <ProductCard key={p.id} p={p} priority={i < 4} />)}
    </div>
  );
}
