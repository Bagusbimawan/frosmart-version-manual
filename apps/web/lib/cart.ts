"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Keranjang tamu (Zustand + localStorage). Saat login, isinya digabung ke keranjang server
 * (POST /cart/merge, Tahap 3). Harga & stok di sini hanya tampilan; checkout memakai data server.
 */
export interface CartLine {
  productId: string;
  slug: string;
  name: string;
  price: number;
  image: string;
  kitchenSlug: string;
  kitchenName: string;
  maxPerOrder: number;
  stock: number;
  qty: number;
}

interface CartState {
  lines: CartLine[];
  add: (line: Omit<CartLine, "qty">, qty: number) => CartLine;
  setQty: (productId: string, qty: number) => void;
  remove: (productId: string) => void;
  clear: () => void;
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      add: (line, qty) => {
        const limit = Math.max(0, Math.min(line.maxPerOrder, line.stock));
        const existing = get().lines.find((l) => l.productId === line.productId);
        const nextQty = Math.min(limit, (existing?.qty ?? 0) + qty);
        const next: CartLine = { ...line, qty: nextQty };
        set({
          lines: existing
            ? get().lines.map((l) => (l.productId === line.productId ? next : l))
            : [...get().lines, next],
        });
        return next;
      },
      setQty: (productId, qty) =>
        set({
          lines: get().lines
            .map((l) => (l.productId === productId ? { ...l, qty: Math.max(0, Math.min(qty, l.maxPerOrder, l.stock)) } : l))
            .filter((l) => l.qty > 0),
        }),
      remove: (productId) => set({ lines: get().lines.filter((l) => l.productId !== productId) }),
      clear: () => set({ lines: [] }),
    }),
    { name: "frosmart-cart", version: 1 },
  ),
);

export const cartCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.qty, 0);
export const cartKitchenCount = (lines: CartLine[]) => new Set(lines.map((l) => l.kitchenSlug)).size;
