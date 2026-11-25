"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronLeft, Search } from "lucide-react";
import { SuggestPanel, useSearchNav } from "@/components/layout/SearchBox";

/**
 * Header cari mobile (Cari-M--*). Saat kolom fokus/sedang mengetik → panel saran (Cari-M--saran);
 * selain itu hasil di bawahnya (children).
 */
export function MobileSearch({ initialQuery, children }: { initialQuery: string; children: React.ReactNode }) {
  const [value, setValue] = useState(initialQuery);
  const [typing, setTyping] = useState(!initialQuery);
  const router = useRouter();
  const go = useSearchNav();
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { setValue(initialQuery); setTyping(!initialQuery); }, [initialQuery]);
  useEffect(() => { if (!initialQuery) ref.current?.focus(); }, [initialQuery]);

  return (
    <>
      <header className="sticky top-0 z-30 flex sm:hidden items-center gap-1.5 border-b border-line bg-white py-2 pl-1.5 pr-3">
        <button type="button" aria-label="Kembali" onClick={() => (typing && initialQuery ? setTyping(false) : router.back())}
          className="grid size-10 place-items-center rounded-full hover:bg-bg"><ChevronLeft size={22} aria-hidden /></button>
        <form role="search" className="relative flex-1" onSubmit={(e) => { e.preventDefault(); if (value.trim()) { setTyping(false); ref.current?.blur(); go({ kind: "query", q: value.trim() }); } }}>
          <label htmlFor={id} className="sr-only">Cari produk</label>
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input ref={ref} id={id} type="search" enterKeyHint="search" value={value} autoComplete="off"
            onChange={(e) => { setValue(e.target.value); setTyping(true); }} onFocus={() => setTyping(true)}
            placeholder="Cari dimsum, bakso, udang…"
            className="h-11 w-full rounded-full border border-transparent bg-[#f1f0ee] pl-10 pr-4 text-[15px] focus:border-purple focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple/30 [&::-webkit-search-cancel-button]:hidden" />
        </form>
      </header>
      {typing ? (
        <div className="sm:hidden">
          <SuggestPanel query={value} activeIndex={-1} listId={id + "-list"} variant="page"
            onPick={(o) => { setTyping(false); if (o.kind === "query") setValue(o.q); go(o); }} />
        </div>
      ) : null}
      <div className={typing ? "max-sm:hidden" : undefined}>{children}</div>
    </>
  );
}
