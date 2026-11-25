"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { SlidersHorizontal } from "lucide-react";
import { BottomSheet, Button, Chip, cn } from "@frosmart/ui";
import { api } from "@/lib/api-client";
import { activeFilterCount, PRICE_BANDS, SORTS, toQuery, type Filters } from "@/lib/filters";
import type { Facet, ProductList } from "@/lib/types";

interface FacetSet { category: Facet[]; kitchen: Facet[]; flag: Facet[] }

const FLAGS = [
  { key: "halal" as const, label: "Bersertifikat halal", chip: "Halal" },
  { key: "in_stock" as const, label: "Stok tersedia saja", chip: "Stok tersedia" },
  { key: "pickup_today" as const, label: "Bisa jemput hari ini", chip: "Jemput hari ini" },
];

function useApply(forcedCategory?: string) {
  const router = useRouter();
  const path = usePathname();
  const [pending, start] = useTransition();
  return {
    pending,
    apply: (f: Filters) => {
      const q = toQuery(forcedCategory ? { ...f, category: [] } : f);
      start(() => router.push(q ? `${path}?${q}` : path, { scroll: false }));
    },
  };
}

const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((v) => v !== x) : [...xs, x]);

/** Sidebar filter desktop (Belanja.jpg). */
export function FilterSidebar({ filters, facets, forcedCategory }: { filters: Filters; facets: FacetSet; forcedCategory?: string }) {
  const { apply, pending } = useApply(forcedCategory);
  const [min, setMin] = useState(filters.price_min ? String(filters.price_min) : "");
  const [max, setMax] = useState(filters.price_max ? String(filters.price_max) : "");
  const id = useId();
  const flagCount = (k: string) => facets.flag.find((f) => f.key === k)?.count ?? 0;
  const reset = () => { setMin(""); setMax(""); apply({ ...filters, category: [], kitchen: [], halal: false, in_stock: false, pickup_today: false, price_min: 0, price_max: 0 }); };

  return (
    <aside aria-label="Filter produk" className={cn("hidden self-start rounded-2xl border border-line bg-white p-5 sm:block", pending && "opacity-70")}>
      <div className="flex items-center justify-between border-b border-line pb-3">
        <h2 className="text-[17px] font-bold">Filter</h2>
        <button type="button" onClick={reset} className="text-sm font-bold text-purple hover:underline">Reset</button>
      </div>

      {!forcedCategory ? (
        <fieldset className="border-b border-line py-4 [&>*:not(legend)]:clear-both">
          <legend className="float-left mb-2 w-full font-bold">Kategori</legend>
          {facets.category.map((c) => (
            <CheckRow key={c.key} id={`${id}-c-${c.key}`} label={c.label} count={c.count} checked={filters.category.includes(c.key)}
              onChange={() => apply({ ...filters, category: toggle(filters.category, c.key) })} />
          ))}
        </fieldset>
      ) : null}

      <fieldset className="border-b border-line py-4 [&>*:not(legend)]:clear-both">
        <legend className="float-left mb-2 w-full font-bold">Dapur</legend>
        {facets.kitchen.map((k) => (
          <CheckRow key={k.key} id={`${id}-k-${k.key}`} label={k.label} count={k.count} checked={filters.kitchen.includes(k.key)}
            onChange={() => apply({ ...filters, kitchen: toggle(filters.kitchen, k.key) })} />
        ))}
        <a href="/dapur" className="mt-1 inline-block text-sm font-bold text-purple hover:underline">Lihat semua dapur</a>
      </fieldset>

      <fieldset className="border-b border-line py-4 [&>*:not(legend)]:clear-both">
        <legend className="float-left mb-2 w-full font-bold">Harga</legend>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); apply({ ...filters, price_min: Number(min) || 0, price_max: Number(max) || 0 }); }}>
          <label className="sr-only" htmlFor={`${id}-min`}>Harga minimum</label>
          <input id={`${id}-min`} inputMode="numeric" placeholder="Rp min" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))}
            onBlur={() => apply({ ...filters, price_min: Number(min) || 0, price_max: Number(max) || 0 })}
            className="h-10 w-full min-w-0 rounded-[10px] border border-line px-3 text-sm focus:border-purple focus:outline-none" />
          <span aria-hidden className="text-muted">–</span>
          <label className="sr-only" htmlFor={`${id}-max`}>Harga maksimum</label>
          <input id={`${id}-max`} inputMode="numeric" placeholder="Rp maks" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))}
            onBlur={() => apply({ ...filters, price_min: Number(min) || 0, price_max: Number(max) || 0 })}
            className="h-10 w-full min-w-0 rounded-[10px] border border-line px-3 text-sm focus:border-purple focus:outline-none" />
          <button type="submit" className="sr-only">Terapkan harga</button>
        </form>
      </fieldset>

      <fieldset className="pt-4 [&>*:not(legend)]:clear-both">
        <legend className="float-left mb-2 w-full font-bold">Lainnya</legend>
        {FLAGS.map((f) => (
          <CheckRow key={f.key} id={`${id}-f-${f.key}`} label={f.label} count={flagCount(f.key)} checked={filters[f.key]}
            onChange={() => apply({ ...filters, [f.key]: !filters[f.key] })} />
        ))}
      </fieldset>
    </aside>
  );
}

function CheckRow({ id, label, count, checked, onChange }: { id: string; label: string; count: number; checked: boolean; onChange: () => void }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 py-1.5 text-[15px]">
      <input id={id} type="checkbox" checked={checked} onChange={onChange} className="size-[18px] rounded accent-purple" />
      <span className="flex-1">{label}</span>
      <span className="num text-xs text-muted">{count}</span>
    </label>
  );
}

export function SortSelect({ filters, forcedCategory, compact }: { filters: Filters; forcedCategory?: string; compact?: boolean }) {
  const { apply } = useApply(forcedCategory);
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className={cn("text-sm text-muted", compact && "sr-only")}>Urutkan</label>
      <select id={id} value={filters.sort} onChange={(e) => apply({ ...filters, sort: e.target.value })}
        className={cn("rounded-[11px] border border-line bg-white text-sm font-semibold focus:border-purple focus:outline-none",
          compact ? "h-10 rounded-full px-3.5" : "h-11 px-3.5")}>
        {SORTS.map((s) => <option key={s.value} value={s.value}>{compact ? `${s.short}` : s.label}</option>)}
      </select>
    </div>
  );
}

/** Chip filter aktif yang bisa dihapus (Bersertifikat halal ×, Stok tersedia ×). */
export function ActiveChips({ filters, facets, forcedCategory }: { filters: Filters; facets: FacetSet; forcedCategory?: string }) {
  const { apply } = useApply(forcedCategory);
  const label = (kind: "category" | "kitchen", k: string) => facets[kind].find((f) => f.key === k)?.label ?? k;
  const chips: { key: string; label: string; remove: () => void }[] = [];
  if (!forcedCategory) filters.category.forEach((c) => chips.push({ key: `c${c}`, label: label("category", c), remove: () => apply({ ...filters, category: filters.category.filter((x) => x !== c) }) }));
  filters.kitchen.forEach((k) => chips.push({ key: `k${k}`, label: label("kitchen", k), remove: () => apply({ ...filters, kitchen: filters.kitchen.filter((x) => x !== k) }) }));
  if (filters.halal) chips.push({ key: "h", label: "Bersertifikat halal", remove: () => apply({ ...filters, halal: false }) });
  if (filters.in_stock) chips.push({ key: "s", label: "Stok tersedia", remove: () => apply({ ...filters, in_stock: false }) });
  if (filters.pickup_today) chips.push({ key: "p", label: "Bisa jemput hari ini", remove: () => apply({ ...filters, pickup_today: false }) });
  if (filters.price_min || filters.price_max) chips.push({ key: "r", label: priceLabel(filters), remove: () => apply({ ...filters, price_min: 0, price_max: 0 }) });
  if (chips.length === 0) return null;
  return (
    <div className="mb-4 hidden flex-wrap gap-2 sm:flex">
      {chips.map((c) => <Chip key={c.key} tone="purple" onRemove={c.remove}>{c.label}</Chip>)}
    </div>
  );
}

function priceLabel(f: Filters) {
  const k = (n: number) => `Rp${Math.round(n / 1000)}rb`;
  if (f.price_min && f.price_max) return `${k(f.price_min)}–${k(f.price_max)}`;
  if (f.price_min) return `≥ ${k(f.price_min)}`;
  return `≤ ${k(f.price_max)}`;
}

/** Tombol "Filter · 2" + bottom sheet (Belanja-M--buka.jpg). */
export function MobileFilter({ filters, facets, forcedCategory }: { filters: Filters; facets: FacetSet; forcedCategory?: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(filters);
  const [preview, setPreview] = useState<number | null>(null);
  const { apply } = useApply(forcedCategory);
  const count = activeFilterCount(filters, !!forcedCategory);

  useEffect(() => { if (open) setDraft(filters); }, [open, filters]);
  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    const q = toQuery({ ...draft, category: forcedCategory ? [forcedCategory] : draft.category }, { per_page: 1 });
    api<ProductList>(`/products?${q}`, { signal: ctl.signal }).then((r) => setPreview(r.total)).catch(() => {});
    return () => ctl.abort();
  }, [draft, open, forcedCategory]);

  const band = PRICE_BANDS.findIndex((b) => b.min === draft.price_min && b.max === draft.price_max);
  const pill = (on: boolean) => cn("rounded-full border px-3.5 py-2 text-sm font-bold", on ? "border-purple bg-purple-soft text-purple" : "border-line bg-white");
  const short = (n: string) => n.replace(" & olahan", "");

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className={cn("inline-flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-bold sm:hidden", count ? "border-purple bg-purple-soft/60 text-purple" : "border-line bg-white")}>
        <SlidersHorizontal size={16} aria-hidden />Filter{count ? ` · ${count}` : ""}
      </button>
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={<span className="flex w-full items-center justify-between">Filter</span>}
        footer={
          <Button block size="lg" onClick={() => { apply(draft); setOpen(false); }}>
            Tampilkan {preview ?? "…"} produk
          </Button>
        }
      >
        <div className="-mt-1 mb-2 flex justify-end">
          <button type="button" className="text-sm font-bold text-purple"
            onClick={() => setDraft({ ...draft, category: [], kitchen: [], halal: false, in_stock: false, pickup_today: false, price_min: 0, price_max: 0 })}>
            Reset
          </button>
        </div>
        {!forcedCategory ? (
          <fieldset className="border-b border-line pb-4 [&>*:not(legend)]:clear-both">
            <legend className="float-left mb-2.5 w-full font-bold">Kategori</legend>
            <div className="flex flex-wrap gap-2">
              {facets.category.map((c) => (
                <button key={c.key} type="button" aria-pressed={draft.category.includes(c.key)} className={pill(draft.category.includes(c.key))}
                  onClick={() => setDraft({ ...draft, category: toggle(draft.category, c.key) })}>{short(c.label)}</button>
              ))}
            </div>
          </fieldset>
        ) : null}
        <fieldset className="border-b border-line py-4 [&>*:not(legend)]:clear-both">
          <legend className="float-left mb-2.5 w-full font-bold">Dapur</legend>
          <div className="flex flex-wrap gap-2">
            {facets.kitchen.map((k) => (
              <button key={k.key} type="button" aria-pressed={draft.kitchen.includes(k.key)} className={pill(draft.kitchen.includes(k.key))}
                onClick={() => setDraft({ ...draft, kitchen: toggle(draft.kitchen, k.key) })}>{k.label}</button>
            ))}
          </div>
        </fieldset>
        <fieldset className="border-b border-line py-4 [&>*:not(legend)]:clear-both">
          <legend className="float-left mb-2.5 w-full font-bold">Harga</legend>
          <div className="flex flex-wrap gap-2">
            {PRICE_BANDS.map((b, i) => (
              <button key={b.label} type="button" aria-pressed={band === i} className={pill(band === i)}
                onClick={() => setDraft(band === i ? { ...draft, price_min: 0, price_max: 0 } : { ...draft, price_min: b.min, price_max: b.max })}>{b.label}</button>
            ))}
          </div>
        </fieldset>
        <fieldset className="pt-4 [&>*:not(legend)]:clear-both">
          <legend className="float-left mb-2.5 w-full font-bold">Lainnya</legend>
          <div className="flex flex-wrap gap-2">
            {FLAGS.map((f) => (
              <button key={f.key} type="button" aria-pressed={draft[f.key]} className={pill(draft[f.key])}
                onClick={() => setDraft({ ...draft, [f.key]: !draft[f.key] })}>{f.chip}</button>
            ))}
          </div>
        </fieldset>
      </BottomSheet>
    </>
  );
}
