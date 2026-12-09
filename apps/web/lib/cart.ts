"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { api } from "./api-client";
import type { CartView } from "./types";

/**
 * Keranjang di browser (Zustand + localStorage).
 * - Tamu: hanya di sini.
 * - Login: isi lokal digabung ke keranjang server (POST /cart/merge), lalu setiap perubahan dikirim
 *   ke server (PUT /cart, ditunda sebentar). Server tetap sumber kebenaran harga & stok.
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
  selected: boolean;
}

interface CartState {
  lines: CartLine[];
  /** true kalau sedang login dan keranjang sudah disinkronkan dengan server. */
  server: boolean;
  add: (line: Omit<CartLine, "qty" | "selected">, qty: number) => CartLine;
  setQty: (productId: string, qty: number) => void;
  remove: (productIds: string[]) => void;
  setSelected: (productIds: string[], selected: boolean) => void;
  clear: () => void;
  fromServer: (view: CartView) => void;
}

const limitOf = (l: { maxPerOrder: number; stock: number }) => Math.max(0, Math.min(l.maxPerOrder, l.stock));

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      server: false,
      add: (line, qty) => {
        const existing = get().lines.find((l) => l.productId === line.productId);
        const next: CartLine = { ...line, qty: Math.min(limitOf(line), (existing?.qty ?? 0) + qty), selected: true };
        set({
          lines: existing ? get().lines.map((l) => (l.productId === line.productId ? next : l)) : [...get().lines, next],
        });
        schedulePush();
        return next;
      },
      setQty: (productId, qty) => {
        set({
          lines: get().lines
            .map((l) => (l.productId === productId ? { ...l, qty: Math.max(0, Math.min(qty, Math.max(1, limitOf(l)))) } : l))
            .filter((l) => l.qty > 0),
        });
        schedulePush();
      },
      remove: (ids) => {
        set({ lines: get().lines.filter((l) => !ids.includes(l.productId)) });
        schedulePush();
      },
      setSelected: (ids, selected) => {
        set({ lines: get().lines.map((l) => (ids.includes(l.productId) ? { ...l, selected } : l)) });
        schedulePush();
      },
      clear: () => set({ lines: [], server: false }),
      fromServer: (view) =>
        set({
          server: true,
          lines: view.kitchens.flatMap((k) =>
            k.items.map((it) => ({
              productId: it.product_id, slug: it.slug, name: it.name, price: it.price, image: it.image,
              kitchenSlug: k.slug, kitchenName: k.name, maxPerOrder: it.max_qty || it.max_per_order, stock: it.max_qty || it.stock,
              qty: it.qty, selected: it.available ? it.selected : true,
            })),
          ),
        }),
    }),
    {
      name: "frosmart-cart",
      version: 2,
      migrate: (state) => {
        const s = state as { lines?: Partial<CartLine>[] };
        return { lines: (s.lines ?? []).map((l) => ({ selected: true, ...l })) as CartLine[], server: false };
      },
    },
  ),
);

export const toApiLines = (lines: CartLine[]) =>
  lines.map((l) => ({ product_id: l.productId, qty: l.qty, selected: l.selected }));

/* ---------- Sinkron ke server (hanya saat login) ---------- */
let timer: ReturnType<typeof setTimeout> | null = null;
let inflight: Promise<void> | null = null;

function schedulePush() {
  if (!useCart.getState().server) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flushCart(), 500);
}

/** Kirim isi keranjang ke server sekarang juga (dipanggil sebelum ke checkout). */
export async function flushCart(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!useCart.getState().server) return;
  if (inflight) await inflight;
  inflight = api<CartView>("/cart", { method: "PUT", body: { items: toApiLines(useCart.getState().lines) } })
    .then(() => undefined)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Setelah login: gabungkan keranjang tamu ke server, lalu pakai isi server. */
export async function mergeGuestCart(): Promise<void> {
  const { lines, server } = useCart.getState();
  const view = await api<CartView>("/cart/merge", { method: "POST", body: { items: server ? [] : toApiLines(lines) } });
  useCart.getState().fromServer(view);
}

/** Ambil ulang keranjang server (mis. setelah pesanan dibuat). */
export async function reloadServerCart(): Promise<void> {
  const view = await api<CartView>("/cart");
  useCart.getState().fromServer(view);
}

export const cartCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.qty, 0);
export const cartKitchenCount = (lines: CartLine[]) => new Set(lines.map((l) => l.kitchenSlug)).size;
