"use client";

import Image from "next/image";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { cn, rupiah } from "@frosmart/ui";
import { api } from "@/lib/api-client";
import { clearRecent, getRecent, pushRecent, removeRecent } from "@/lib/recent-search";
import type { Suggest } from "@/lib/types";

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

/** Sorot awalan yang diketik: "dim" → <b>dim</b>sum ayam */
function Highlight({ text, prefix }: { text: string; prefix: string }) {
  const p = prefix.trim().toLowerCase();
  if (p && text.toLowerCase().startsWith(p)) {
    return <><b className="font-bold">{text.slice(0, p.length)}</b>{text.slice(p.length)}</>;
  }
  return <>{text}</>;
}

type Option = { kind: "query"; q: string } | { kind: "product"; slug: string };

/**
 * Isi panel saran (Cari--saran.jpg / Cari-M--saran.jpg). Dipakai dropdown desktop & halaman /cari mobile.
 */
export function SuggestPanel({ query, onPick, activeIndex, listId, variant }: {
  query: string; onPick: (o: Option) => void; activeIndex: number; listId: string; variant: "dropdown" | "page";
}) {
  const q = useDebounced(query.trim(), 180);
  const { data } = useQuery({
    queryKey: ["suggest", q],
    queryFn: ({ signal }) => api<Suggest>(`/search/suggest?q=${encodeURIComponent(q)}`, { signal }),
    placeholderData: (prev) => prev,
  });
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => setRecent(getRecent()), []);
  const options = useMemo(() => optionList(data, q), [data, q]);
  const page = variant === "page";
  let idx = -1;

  return (
    <div className={cn(page ? "space-y-5 px-4 py-4" : "space-y-4 p-4")}>
      {recent.length > 0 ? (
        <section>
          <div className="flex items-center justify-between">
            <h2 className="label-mono text-muted">Pencarian terakhir</h2>
            {page ? <button type="button" className="text-sm font-bold text-purple" onClick={() => { clearRecent(); setRecent([]); }}>Hapus</button> : null}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {recent.map((r) => (
              <span key={r} className="inline-flex items-center rounded-full bg-[#efedf3] text-sm font-semibold">
                <button type="button" className="py-1.5 pl-3 pr-1.5" onClick={() => onPick({ kind: "query", q: r })}>{r}</button>
                {!page ? (
                  <button type="button" aria-label={`Hapus ${r} dari pencarian terakhir`} className="py-1.5 pl-0.5 pr-2.5 text-muted"
                    onClick={() => { removeRecent(r); setRecent(getRecent()); }}>
                    <X size={12} aria-hidden />
                  </button>
                ) : <span className="pr-1.5" />}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      <div role="listbox" id={listId} aria-label="Saran pencarian" className="space-y-4">
        {data && q && data.suggestions.length > 0 ? (
          <section className={cn(page && "rounded-2xl border border-line bg-white px-4")}>
            {!page ? <h2 className="label-mono text-muted">Saran untuk “{q}”</h2> : null}
            <ul className={cn(!page && "mt-1")}>
              {data.suggestions.map((s) => {
                idx++;
                const i = idx;
                return (
                  <li key={s.query} id={`${listId}-${i}`} role="option" aria-selected={activeIndex === i}
                    className={cn("flex cursor-pointer items-center gap-3 rounded-lg py-2.5", !page && "px-1", page && "border-b border-line last:border-0",
                      activeIndex === i && "bg-purple-soft")}
                    onMouseDown={(e) => { e.preventDefault(); onPick({ kind: "query", q: s.query }); }}>
                    <Search size={16} className="text-muted" aria-hidden />
                    <span className="flex-1 text-[15px]"><Highlight text={s.query} prefix={q} /></span>
                    <span className="text-sm text-muted">{page ? s.count : `${s.count} produk`}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {data && q && data.products.length > 0 ? (
          <section>
            <h2 className="label-mono text-muted">Produk</h2>
            <ul className="mt-2 space-y-1">
              {data.products.map((p) => {
                idx++;
                const i = idx;
                return (
                  <li key={p.id} id={`${listId}-${i}`} role="option" aria-selected={activeIndex === i}
                    className={cn("flex cursor-pointer items-center gap-3 rounded-lg p-1.5", activeIndex === i && "bg-purple-soft")}
                    onMouseDown={(e) => { e.preventDefault(); onPick({ kind: "product", slug: p.slug }); }}>
                    {p.image ? <Image src={p.image} alt="" width={48} height={48} className="size-12 rounded-lg object-cover" /> : <span className="size-12 rounded-lg bg-line" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-bold">{p.name}</span>
                      <span className="block truncate text-sm text-muted">{p.kitchen_name}</span>
                    </span>
                    <span className="text-[15px] font-bold">{rupiah(p.price)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>

      {data && data.popular.length > 0 ? (
        <section className={cn(!page && q && "border-t border-line pt-4")}>
          <h2 className="label-mono text-muted">{page ? "Populer" : "Populer minggu ini"}</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {data.popular.map((p) => (
              <button key={p} type="button" onClick={() => onPick({ kind: "query", q: p })}
                className="rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-semibold hover:border-ink/40">
                {p}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <span className="sr-only" aria-live="polite">{data && q ? `${options.length} saran` : ""}</span>
    </div>
  );
}

function optionList(data: Suggest | undefined, q: string): Option[] {
  if (!data || !q) return [];
  return [
    ...data.suggestions.map((s) => ({ kind: "query" as const, q: s.query })),
    ...data.products.map((p) => ({ kind: "product" as const, slug: p.slug })),
  ];
}

export function useSearchNav() {
  const router = useRouter();
  return (o: Option) => {
    if (o.kind === "product") router.push(`/p/${o.slug}`);
    else {
      pushRecent(o.q);
      router.push(`/cari?q=${encodeURIComponent(o.q)}`);
    }
  };
}

/** Kolom cari header desktop + dropdown saran. */
export function SearchBox() {
  const params = useSearchParams();
  const path = usePathname();
  const [value, setValue] = useState(path === "/cari" ? params.get("q") ?? "" : "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const go = useSearchNav();
  const inputRef = useRef<HTMLInputElement>(null);
  const q = value.trim();
  const { data } = useQuery({
    queryKey: ["suggest", useDebounced(q, 180)],
    queryFn: ({ signal }) => api<Suggest>(`/search/suggest?q=${encodeURIComponent(q)}`, { signal }),
    enabled: open,
    placeholderData: (prev) => prev,
  });
  const options = optionList(data, q);

  useEffect(() => { if (path === "/cari") setValue(params.get("q") ?? ""); }, [path, params]);

  const pick = (o: Option) => {
    setOpen(false);
    setActive(-1);
    if (o.kind === "query") setValue(o.q);
    inputRef.current?.blur();
    go(o);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, options.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, -1)); }
    else if (e.key === "Escape") { setOpen(false); setActive(-1); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const o = active >= 0 ? options[active] : undefined;
      if (o) pick(o);
      else if (q) pick({ kind: "query", q });
    }
  };

  return (
    <div className="relative" role="search">
      <label htmlFor={`${listId}-input`} className="sr-only">Cari produk</label>
      <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
      <input
        ref={inputRef}
        id={`${listId}-input`}
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={value}
        placeholder="Cari dimsum, bakso, udang…"
        onChange={(e) => { setValue(e.target.value); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={onKey}
        className="h-11 w-full rounded-full border border-line bg-[#f6f5f3] pl-11 pr-4 text-[15px] placeholder:text-muted focus:border-purple focus:bg-white focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {open ? (
        <div className="absolute left-1/2 top-[calc(100%+8px)] z-40 w-[min(552px,90vw)] -translate-x-1/2 rounded-2xl border border-line bg-white shadow-pop">
          <SuggestPanel query={value} onPick={pick} activeIndex={active} listId={listId} variant="dropdown" />
        </div>
      ) : null}
    </div>
  );
}
