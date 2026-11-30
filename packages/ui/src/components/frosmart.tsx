"use client";

import { useId, useState, type ReactNode } from "react";
import { Check, MessageCircle } from "lucide-react";
import { cn } from "../cn";
import { isTempSafe, phoneDisplay, temp, waLink } from "../format";
import { Button } from "./base";
import { Dialog } from "./interactive";

/* ---------- Temp: nilai suhu; di atas −15 °C ditandai merah ---------- */
export function Temp({ value, className }: { value: number; className?: string }) {
  const safe = isTempSafe(value);
  return (
    <span className={cn("num", !safe && "font-semibold text-danger", className)}>
      {temp(value)}
      {!safe ? <span className="sr-only"> (di atas batas aman −15 °C)</span> : null}
    </span>
  );
}

/* ---------- TempLogSlip: struk log suhu, kertas miring −1° ---------- */
export interface TempLogRow { time?: string; label: string; value?: number | null }

export function TempLogSlip({ rows, footer = "Dicatat oleh tim Frosmart", className }: {
  rows: TempLogRow[]; footer?: string; className?: string;
}) {
  return (
    <figure
      className={cn("w-full max-w-[310px] -rotate-1 rounded-sm bg-paper px-4 py-3.5 font-mono text-[13px] text-ink shadow-slip", className)}
      aria-label="Log suhu pengiriman"
    >
      <div className="flex justify-between text-[11px] font-semibold tracking-wider">
        <span>FROSMART</span><span className="text-muted">LOG SUHU</span>
      </div>
      <table className="mt-2 w-full border-collapse">
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-dashed border-[#d8d4c8]">
              <td className="w-12 py-2 pr-2 text-muted">{r.time ?? "–"}</td>
              <td className={cn("py-2", r.value == null && "text-muted")}>{r.label}</td>
              <td className="py-2 text-right">
                {r.value == null ? <span className="text-muted">menunggu</span> : <Temp value={r.value} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="border-t border-dashed border-[#d8d4c8] pt-2 text-[11px] text-muted">{footer}</figcaption>
    </figure>
  );
}

/* ---------- DashedTimeline: timeline garis putus-putus ---------- */
export interface TimelineItem { title?: ReactNode; time: string; description?: ReactNode }

export function DashedTimeline({ items, variant = "steps", className }: {
  items: TimelineItem[];
  /** steps: titik ungu (kiriman). history: titik abu, item pertama ungu (riwayat status). */
  variant?: "steps" | "history";
  className?: string;
}) {
  return (
    <ol className={cn("relative", className)}>
      {items.map((it, i) => {
        const first = i === 0;
        const last = i === items.length - 1;
        const dot = variant === "steps"
          ? first ? "bg-purple border-purple" : "bg-white border-purple"
          : first ? "bg-purple border-purple" : "bg-[#cfcbd8] border-[#cfcbd8]";
        return (
          <li key={i} className={cn("relative pl-6", !last && (variant === "history" ? "pb-5" : "pb-3.5"))}>
            {!last ? <span aria-hidden className="absolute left-[5px] top-3.5 bottom-0 border-l-2 border-dashed border-purple/60" /> : null}
            <span aria-hidden className={cn("absolute left-0 top-1 size-3 rounded-full border-2", dot)} />
            {variant === "history" ? (
              <>
                <p className="num text-[13px] text-muted">{it.time}</p>
                <p className="text-[15px]">{it.description ?? it.title}</p>
              </>
            ) : (
              <>
                <p className="text-[15px]"><span className="font-bold">{it.title}</span> <span className="num text-[13px] text-muted">· {it.time}</span></p>
                {it.description ? <p className="text-sm text-muted">{it.description}</p> : null}
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- StatusStepper: 7 tahap ---------- */
export const ORDER_STEPS = [
  "Pesanan dibuat", "Bukti dikirim", "Pembayaran diterima", "Dikemas dapur", "Dikirim", "Diterima", "Selesai",
] as const;

/**
 * current: indeks tahap aktif (0–6). Tahap sebelum current = selesai (centang ungu),
 * tahap current = kuning bernomor (atau merah bila `problem`, mis. bukti ditolak).
 * `allDone` untuk status Selesai.
 */
export function StatusStepper({ current, problem, allDone, stopped, className }: {
  current: number; problem?: boolean; allDone?: boolean;
  /** Pesanan dibatalkan: tahap sebelum current selesai, tanpa tahap aktif. */
  stopped?: boolean; className?: string;
}) {
  return (
    <ol className={cn("grid grid-cols-7", className)} aria-label="Tahap pesanan">
      {ORDER_STEPS.map((label, i) => {
        const done = allDone || i < current;
        const active = !allDone && !stopped && i === current;
        return (
          <li key={label} className="relative flex flex-col items-center text-center" aria-current={active ? "step" : undefined}>
            {i > 0 ? (
              <span aria-hidden className={cn("absolute right-1/2 top-[15px] h-0.5 w-full", (done || active) && !(stopped && i >= current) ? "bg-purple" : "bg-line")} />
            ) : null}
            <span
              className={cn(
                "relative z-10 grid size-[30px] place-items-center rounded-full text-xs font-bold num",
                done && "bg-purple text-white",
                active && !problem && "bg-yellow text-ink ring-4 ring-yellow/30",
                active && problem && "bg-danger text-white ring-4 ring-danger/20",
                !done && !active && "border border-line bg-[#f3f2f6] text-muted",
              )}
            >
              {done ? <Check size={14} strokeWidth={3} aria-hidden /> : i + 1}
            </span>
            <span className={cn("mt-2 hidden text-[13px] sm:block", active ? "font-bold text-ink" : done ? "font-semibold text-ink" : "text-muted")}>
              {label}
            </span>
            <span className="sr-only">{done ? " (selesai)" : active ? " (sekarang)" : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- ProofPhoto: foto serah terima / bukti, atau kotak kosong putus-putus ---------- */
export function ProofPhoto({ src, alt, caption, emptyLabel, onClick, className }: {
  src?: string | null; alt: string; caption?: string; emptyLabel?: string; onClick?: () => void; className?: string;
}) {
  if (!src) {
    return (
      <div className={cn("grid aspect-[16/9] place-items-center rounded-xl border border-dashed border-[#cfcbd8] p-3 text-center text-sm text-muted", className)}>
        {emptyLabel ?? caption}
      </div>
    );
  }
  const img = (
    // eslint-disable-next-line @next/next/no-img-element -- URL presigned berumur pendek, tidak lewat next/image
    <img src={src} alt={alt} loading="lazy" className="aspect-[16/9] w-full rounded-xl object-cover" />
  );
  return (
    <figure className={className}>
      {onClick ? <button type="button" onClick={onClick} className="block w-full" aria-label={`Perbesar: ${alt}`}>{img}</button> : img}
      {caption ? <figcaption className="mt-1.5 text-xs text-muted">{caption}</figcaption> : null}
    </figure>
  );
}

/* ---------- WaButton: buka wa.me dengan teks template ---------- */
/**
 * Pembeli: tombol langsung ke WA Frosmart.
 * Admin (`editable`): dialog pratinjau teks yang bisa diedit, lalu "Buka WhatsApp".
 * `onOpened` dipanggil untuk mencatat "WA dibuka" (bukan "terkirim").
 */
export function WaButton({ phone, text = "", editable, onOpened, children, recipientName, variant = "wa", size = "md", block, className }: {
  phone: string; text?: string; editable?: boolean; onOpened?: (finalText: string) => void; children: ReactNode;
  recipientName?: string; variant?: "wa" | "outline"; size?: "sm" | "md" | "lg"; block?: boolean; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(text);
  const id = useId();
  const launch = (t: string) => {
    window.open(waLink(phone, t), "_blank", "noopener,noreferrer");
    onOpened?.(t);
  };
  if (!editable) {
    return (
      <a
        href={waLink(phone, text || undefined)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => onOpened?.(text)}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-[11px] font-bold transition-colors",
          variant === "wa" ? "bg-wa-dark text-white hover:bg-[#126b33]" : "border border-ink/80 bg-white text-ink hover:bg-bg",
          size === "sm" ? "h-9 px-3 text-sm" : size === "lg" ? "h-13 px-6" : "h-11 px-4 text-[15px]",
          block && "w-full", className,
        )}
      >
        {children}
      </a>
    );
  }
  return (
    <>
      <Button variant={variant} size={size} block={block} className={className} onClick={() => { setDraft(text); setOpen(true); }}>
        <MessageCircle size={16} aria-hidden />{children}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Pesan WhatsApp${recipientName ? ` ke ${recipientName}` : ""}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Batal</Button>
            <Button variant="wa" onClick={() => { launch(draft); setOpen(false); }} disabled={!draft.trim()}>Buka WhatsApp</Button>
          </>
        }
      >
        <p className="text-sm text-muted">Ke {phoneDisplay(phone)}. Periksa atau ubah teks, lalu kirim sendiri dari WhatsApp.</p>
        <label htmlFor={id} className="mt-3 block text-sm font-bold">Teks pesan</label>
        <textarea
          id={id}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={6}
          className="mt-1.5 w-full rounded-[11px] border border-line p-3 text-[15px] focus:border-purple focus:outline-none"
        />
      </Dialog>
    </>
  );
}
