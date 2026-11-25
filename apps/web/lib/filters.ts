// Filter katalog disimpan di URL supaya bisa dibagikan & tombol kembali berfungsi.

export interface Filters {
  category: string[];
  kitchen: string[];
  halal: boolean;
  in_stock: boolean;
  pickup_today: boolean;
  price_min: number;
  price_max: number;
  sort: string;
  q: string;
}

export type SP = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const csv = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

export function parseFilters(sp: SP, forcedCategory?: string): Filters {
  return {
    category: forcedCategory ? [forcedCategory] : csv(one(sp.category)),
    kitchen: csv(one(sp.kitchen)),
    halal: one(sp.halal) === "1",
    in_stock: one(sp.in_stock) === "1",
    pickup_today: one(sp.pickup_today) === "1",
    price_min: Number(one(sp.price_min)) || 0,
    price_max: Number(one(sp.price_max)) || 0,
    sort: one(sp.sort) || "relevan",
    q: one(sp.q),
  };
}

/** Query string untuk API /products (dan URL halaman, tanpa page). */
export function toQuery(f: Filters, extra: Record<string, string | number> = {}): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.category.length) p.set("category", f.category.join(","));
  if (f.kitchen.length) p.set("kitchen", f.kitchen.join(","));
  if (f.halal) p.set("halal", "1");
  if (f.in_stock) p.set("in_stock", "1");
  if (f.pickup_today) p.set("pickup_today", "1");
  if (f.price_min) p.set("price_min", String(f.price_min));
  if (f.price_max) p.set("price_max", String(f.price_max));
  if (f.sort && f.sort !== "relevan") p.set("sort", f.sort);
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
}

export function activeFilterCount(f: Filters, ignoreCategory = false): number {
  return (ignoreCategory ? 0 : f.category.length) + f.kitchen.length + (f.halal ? 1 : 0) + (f.in_stock ? 1 : 0) +
    (f.pickup_today ? 1 : 0) + (f.price_min || f.price_max ? 1 : 0);
}

export const SORTS = [
  { value: "relevan", label: "Paling relevan", short: "Relevan" },
  { value: "terlaris", label: "Terlaris", short: "Terlaris" },
  { value: "termurah", label: "Harga terendah", short: "Termurah" },
  { value: "termahal", label: "Harga tertinggi", short: "Termahal" },
  { value: "rating", label: "Rating tertinggi", short: "Rating" },
  { value: "terbaru", label: "Terbaru", short: "Terbaru" },
];

export const PRICE_BANDS = [
  { label: "< Rp50rb", min: 0, max: 49999 },
  { label: "Rp50–75rb", min: 50000, max: 75000 },
  { label: "> Rp75rb", min: 75001, max: 0 },
];
