"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { flushCart, useCart } from "@/lib/cart";
import type { OrderDetail } from "@/lib/types";

/** "Beli lagi" / "Pesan ulang": masukkan barang pesanan ke keranjang (harga & stok terbaru dicek di keranjang). */
export function BuyAgain({ orderNo, label = "Beli lagi", variant = "outline", className, size }: {
  orderNo: string; label?: string; variant?: "outline" | "primary"; className?: string; size?: "md" | "lg";
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant={variant} size={size} className={className} loading={busy} onClick={async () => {
      setBusy(true);
      try {
        const d = await api<OrderDetail>(`/orders/${orderNo}`);
        const add = useCart.getState().add;
        for (const sh of d.shipments) {
          for (const it of sh.items) {
            const p = d.payment.items.find((x) => x.name === it.name);
            if (!p) continue;
            add({ productId: p.product_id, slug: p.slug, name: p.name, price: p.unit_price, image: p.image, kitchenSlug: sh.kitchen_slug ?? "", kitchenName: sh.kitchen_name, maxPerOrder: 99, stock: 99 }, it.qty);
          }
        }
        await flushCart().catch(() => undefined);
        router.push("/keranjang");
      } catch (e) {
        setBusy(false);
        toast({ tone: "error", title: "Gagal menambahkan ke keranjang", description: e instanceof ApiError ? e.message : "Coba lagi." });
      }
    }}>
      {label}
    </Button>
  );
}
