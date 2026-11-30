import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { Star } from "lucide-react";
import { cn } from "../cn";
import { rupiah } from "../format";

/* ---------- Button ---------- */
type ButtonVariant = "primary" | "outline" | "ghost" | "dark" | "danger" | "wa" | "soft";
type ButtonSize = "sm" | "md" | "lg";

const btnVariant: Record<ButtonVariant, string> = {
  primary: "bg-purple text-white hover:bg-[#5b21b6] disabled:bg-line disabled:text-muted",
  outline: "border border-ink/80 bg-white text-ink hover:bg-bg disabled:text-muted disabled:border-line",
  soft: "border border-purple text-purple bg-white hover:bg-purple-soft disabled:border-line disabled:text-muted",
  ghost: "text-purple hover:bg-purple-soft",
  dark: "bg-ink text-white hover:bg-black",
  danger: "bg-danger text-white hover:bg-[#912018]",
  wa: "bg-wa-dark text-white hover:bg-[#126b33]",
};
const btnSize: Record<ButtonSize, string> = {
  sm: "h-9 px-3 text-sm",
  md: "h-11 px-4 text-[15px]",
  lg: "h-13 px-6 text-base",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", block, loading, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-[11px] font-bold transition-colors disabled:cursor-not-allowed",
        btnVariant[variant], btnSize[size], block && "w-full", className,
      )}
      {...rest}
    >
      {loading ? <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden /> : null}
      {children}
    </button>
  );
});

/* ---------- Chip / status pill ---------- */
export type ChipTone = "purple" | "success" | "warn" | "danger" | "ice" | "yellow" | "neutral" | "dark";
const chipTone: Record<ChipTone, string> = {
  purple: "bg-purple-soft text-purple",
  success: "bg-success-soft text-success",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  ice: "bg-ice text-ice-ink",
  yellow: "bg-yellow-soft text-yellow-ink",
  neutral: "bg-[#efedf3] text-ink",
  dark: "bg-ink text-white",
};

export function Chip({ tone = "neutral", className, children, onRemove, ...rest }:
  HTMLAttributes<HTMLSpanElement> & { tone?: ChipTone; onRemove?: () => void }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold", chipTone[tone], className)} {...rest}>
      {children}
      {onRemove ? (
        <button type="button" onClick={onRemove} aria-label="Hapus filter" className="-mr-1 rounded-full px-1 leading-none hover:bg-black/5">×</button>
      ) : null}
    </span>
  );
}

/* ---------- PlaceholderChip: data yang belum diisi admin ---------- */
export function PlaceholderChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn("inline-flex items-center rounded-md border border-dashed border-[#d9a400] bg-yellow-soft px-2 py-0.5 font-mono text-xs font-semibold text-yellow-ink", className)}
      title="Belum diisi admin"
    >
      {children}
    </span>
  );
}

/** Tampilkan nilai, atau PlaceholderChip kalau kosong. */
export function ValueOr({ value, placeholder }: { value?: string | null; placeholder: string }) {
  return value ? <>{value}</> : <PlaceholderChip>{placeholder}</PlaceholderChip>;
}

/* ---------- Card ---------- */
export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-line bg-white", className)} {...rest} />;
}

/* ---------- Price ---------- */
export function Price({ value, className, strike }: { value: number; className?: string; strike?: number }) {
  return (
    <span className={cn("font-extrabold tabular-nums", className)}>
      {rupiah(value)}
      {strike ? <s className="ml-2 text-sm font-medium text-muted">{rupiah(strike)}</s> : null}
    </span>
  );
}

/* ---------- Rating ---------- */
export function Rating({ value, count, size = 14, showValue = true }: { value: number; count?: number; size?: number; showValue?: boolean }) {
  const label = `Rating ${value.toFixed(1).replace(".", ",")} dari 5${count != null ? `, ${count} ulasan` : ""}`;
  return (
    <span className="inline-flex items-center gap-1.5" aria-label={label} role="img">
      <span className="inline-flex" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          <Star key={i} size={size} className={i <= Math.round(value) ? "fill-[#f5a524] text-[#f5a524]" : "fill-line text-line"} />
        ))}
      </span>
      {showValue ? <span className="text-sm font-bold" aria-hidden>{value.toFixed(1).replace(".", ",")}</span> : null}
      {count != null ? <span className="text-sm text-muted" aria-hidden>· {count} ulasan</span> : null}
    </span>
  );
}

/* ---------- Skeleton ---------- */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block animate-pulse rounded-md bg-[#ebe9f0]", className)} />;
}

/** Pola 12 · Memuat data: 3 baris skeleton + pesan kalau > 10 detik. */
export function SkeletonList({ rows = 3, slowHint }: { rows?: number; slowHint?: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">Memuat…</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2 rounded-xl bg-white p-4">
          <Skeleton className="h-3 w-3/5" />
          <Skeleton className="h-3 w-2/5" />
        </div>
      ))}
      {slowHint ? <p className="text-center text-sm text-muted">{slowHint}</p> : null}
    </div>
  );
}

/* ---------- Empty: kartu "KOSONG" miring ---------- */
export function Empty({ title, description, action, label = "KOSONG", className }: {
  title: string; description?: ReactNode; action?: ReactNode; label?: string; className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-10 text-center", className)}>
      <div aria-hidden className="mb-4 grid h-[72px] w-24 -rotate-3 place-items-center rounded-lg border border-dashed border-[#cfcbd8] bg-paper font-mono text-[11px] font-semibold text-muted">
        {label}
      </div>
      <h3 className="text-lg font-bold">{title}</h3>
      {description ? <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

/* ---------- Field ---------- */
export function Field({ label, htmlFor, error, hint, children, className }: {
  label: string; htmlFor: string; error?: string; hint?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-sm font-bold">{label}</label>
      {children}
      {error ? <p id={`${htmlFor}-error`} className="text-sm text-danger">{error}</p>
        : hint ? <p id={`${htmlFor}-hint`} className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export const inputClass =
  "h-11 w-full rounded-[11px] border border-line bg-white px-3.5 text-[15px] placeholder:text-muted/70 focus:border-purple focus:outline-none aria-[invalid=true]:border-danger";
