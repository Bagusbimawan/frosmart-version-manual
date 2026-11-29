"use client";

import Image from "next/image";
import { Check } from "lucide-react";
import { cn } from "@frosmart/ui";

const STEPS = ["Keranjang", "Checkout", "Transfer & bukti", "Verifikasi"];

/** Langkah 1–4 di atas Keranjang & Checkout (desktop). */
export function FlowStepper({ current }: { current: 1 | 2 | 3 | 4 }) {
  return (
    <ol aria-label="Langkah pembelian" className="hidden items-center gap-3 sm:flex">
      {STEPS.map((s, i) => {
        const n = i + 1;
        const active = n === current;
        return (
          <li key={s} className="flex items-center gap-3" aria-current={active ? "step" : undefined}>
            {i > 0 ? <span aria-hidden className="h-0.5 w-4 rounded bg-[#d9d5e0]" /> : null}
            <span className={cn("grid size-6 place-items-center rounded-full text-xs font-semibold", active ? "bg-purple text-white" : "bg-[#ebe8f0] text-muted")}>{n}</span>
            <span className={cn("text-[15px]", active ? "font-bold text-purple" : "font-semibold text-ink/80")}>{s}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Kotak centang ungu (keranjang). */
export function CheckBox({ checked, onChange, label, disabled, className }: {
  checked: boolean; onChange?: (v: boolean) => void; label: string; disabled?: boolean; className?: string;
}) {
  return (
    <label className={cn("relative inline-grid size-[22px] shrink-0 cursor-pointer place-items-center", disabled && "cursor-not-allowed", className)}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} aria-label={label}
        className="peer size-[22px] cursor-[inherit] appearance-none rounded-[6px] border-2 border-[#cfcad8] bg-white checked:border-purple checked:bg-purple focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple disabled:border-line disabled:bg-[#f4f3f6]" />
      <Check aria-hidden size={15} strokeWidth={3.2} className="pointer-events-none absolute hidden text-white peer-checked:block" />
    </label>
  );
}

/** Ikon dapur kecil di kepala grup. */
export function KitchenIcon({ size = 26 }: { size?: number }) {
  return <Image src="/brand/logo-icon.png" alt="" width={size} height={size} className="rounded-[7px]" style={{ width: size, height: size }} />;
}
