"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useId } from "react";
import { SORTS } from "@/lib/filters";

export function KitchenSort({ value, withRelevance }: { value: string; withRelevance?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="sr-only">Urutkan</label>
      <select id={id} value={value}
        onChange={(e) => { const p = new URLSearchParams(sp); p.set("sort", e.target.value); router.push(`${path}?${p}`, { scroll: false }); }}
        className="h-11 rounded-[11px] border border-line bg-white px-3.5 text-sm font-semibold focus:border-purple focus:outline-none">
        {SORTS.filter((s) => withRelevance || s.value !== "relevan").map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </>
  );
}
