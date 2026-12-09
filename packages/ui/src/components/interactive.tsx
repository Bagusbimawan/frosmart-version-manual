"use client";

import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type KeyboardEvent, type ReactNode,
} from "react";
import { Check, CircleAlert, Copy, X } from "lucide-react";
import { cn } from "../cn";
import { Button } from "./base";

/* ---------- Tabs (pill, mis. "Ongkir & area · Jadwal jemput · Permintaan produk · 4") ---------- */
export interface TabItem { value: string; label: ReactNode; count?: number }

export function Tabs({ items, value, onChange, label, className }: {
  items: TabItem[]; value: string; onChange: (v: string) => void; label: string; className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + items.length) % items.length;
    refs.current[n]?.focus();
    onChange(items[n]!.value);
  };
  return (
    <div role="tablist" aria-label={label} className={cn("flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]", className)}>
      {items.map((t, i) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            ref={(el) => { refs.current[i] = el; }}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              "shrink-0 whitespace-nowrap rounded-full border px-4 py-2 text-sm font-bold transition-colors",
              active ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-ink/40",
            )}
          >
            {t.label}{t.count != null ? ` · ${t.count}` : ""}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Segmented (pilihan 2–4 opsi, mis. Masuk/Daftar) ---------- */
export function Segmented<T extends string>({ options, value, onChange, label, className }: {
  options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label: string; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex rounded-xl bg-[#efedf3] p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn("flex-1 rounded-[9px] px-4 py-2 text-sm font-bold transition",
            o.value === value ? "bg-white text-ink shadow-sm" : "text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- Dialog (native <dialog>: fokus terkunci & Esc otomatis) ---------- */
export function Dialog({ open, onClose, title, children, footer, className, dismissable = true }: {
  open: boolean; onClose: () => void; title: ReactNode; children?: ReactNode; footer?: ReactNode;
  className?: string; dismissable?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); if (dismissable) onClose(); }}
      onClick={(e) => { if (dismissable && e.target === ref.current) onClose(); }}
      className={cn("m-auto w-[min(440px,calc(100vw-32px))] rounded-2xl bg-white p-0 text-ink shadow-pop backdrop:bg-ink/40", className)}
    >
      {open ? (
        <div className="p-5 sm:p-6">
          <h2 id={titleId} className="text-xl font-extrabold tracking-tight">{title}</h2>
          {children ? <div className="mt-3 text-[15px] leading-relaxed text-ink/90">{children}</div> : null}
          {footer ? <div className="mt-5 flex justify-end gap-2">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/**
 * ConfirmDialog — wajib untuk aksi yang memindahkan uang atau mengabari pembeli.
 * `requireCheck` menampilkan centang (mis. "Saya sudah cek mutasi rekening") yang harus dicentang dulu.
 */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel, tone = "primary", requireCheck, loading }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title: ReactNode; children?: ReactNode;
  confirmLabel: string; tone?: "primary" | "danger"; requireCheck?: string; loading?: boolean;
}) {
  const [checked, setChecked] = useState(false);
  const id = useId();
  useEffect(() => { if (!open) setChecked(false); }, [open]);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>Batal</Button>
          <Button variant={tone} onClick={onConfirm} loading={loading} disabled={!!requireCheck && !checked}>{confirmLabel}</Button>
        </>
      }
    >
      {children}
      {requireCheck ? (
        <label htmlFor={id} className="mt-4 flex cursor-pointer items-center gap-2.5 text-[15px]">
          <input id={id} type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="size-4 accent-purple" />
          {requireCheck}
        </label>
      ) : null}
    </Dialog>
  );
}

/* ---------- BottomSheet (mobile ≤ 640 px) ---------- */
export function BottomSheet({ open, onClose, title, children, footer }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="mx-0 mb-0 mt-auto max-h-[88dvh] w-full max-w-none rounded-t-[20px] bg-white p-0 text-ink backdrop:bg-ink/40 open:animate-sheet-up"
    >
      {open ? (
        <div className="flex max-h-[88dvh] flex-col">
          <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-line" aria-hidden />
          <div className="flex items-center justify-between px-5 pb-2 pt-3">
            <h2 id={titleId} className="text-lg font-extrabold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Tutup" className="rounded-full p-1.5 hover:bg-bg"><X size={20} /></button>
          </div>
          <div className="flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {footer ? <div className="border-t border-line bg-white px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/* ---------- Toast (pola 04 berhasil, 05 gagal + Coba lagi) ---------- */
export interface ToastInput {
  tone?: "success" | "error";
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  /** Detik untuk aksi "Batalkan (8)". */
  undoSeconds?: number;
  onUndo?: () => void;
}
interface ToastItem extends ToastInput { id: number }

const ToastCtx = createContext<{ toast: (t: ToastInput) => void } | null>(null);

export function useToast() {
  const c = useContext(ToastCtx);
  if (!c) throw new Error("useToast harus di dalam <ToastProvider>");
  return c.toast;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const remove = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const toast = useCallback((t: ToastInput) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
  }, []);
  return (
    <ToastCtx.Provider value={{ toast }}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end sm:px-6">
        {items.map((t) => <ToastView key={t.id} t={t} onDone={() => remove(t.id)} />)}
      </div>
    </ToastCtx.Provider>
  );
}

function ToastView({ t, onDone }: { t: ToastItem; onDone: () => void }) {
  const [left, setLeft] = useState(t.undoSeconds ?? 0);
  useEffect(() => {
    if (t.tone === "error" && t.action) return; // error dengan aksi tetap tampil sampai ditutup
    const ms = t.undoSeconds ? t.undoSeconds * 1000 : 5000;
    const done = setTimeout(onDone, ms);
    const tick = t.undoSeconds ? setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000) : undefined;
    return () => { clearTimeout(done); if (tick) clearInterval(tick); };
  }, [t, onDone]);
  const err = t.tone === "error";
  return (
    <div role={err ? "alert" : "status"} className="pointer-events-auto flex w-full max-w-md animate-toast-in items-start gap-3 rounded-2xl bg-ink px-4 py-3.5 text-white shadow-pop">
      <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", err ? "bg-danger" : "bg-success")} aria-hidden>
        {err ? <CircleAlert size={15} /> : <Check size={15} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold">{t.title}</p>
        {t.description ? <p className="mt-0.5 text-sm text-white/80">{t.description}</p> : null}
      </div>
      {t.onUndo && left > 0 ? (
        <button type="button" className="shrink-0 text-sm font-bold text-yellow" onClick={() => { t.onUndo!(); onDone(); }}>
          Batalkan ({left})
        </button>
      ) : null}
      {t.action ? (
        <button type="button" className="shrink-0 rounded-lg bg-white px-2.5 py-1 text-sm font-bold text-ink" onClick={() => { t.action!.onClick(); onDone(); }}>
          {t.action.label}
        </button>
      ) : null}
    </div>
  );
}

/* ---------- CopyButton (rekening, nominal, resi) ---------- */
export function CopyButton({ value, label = "Salin", compact, className, tone = "light" }: { value: string; label?: string; compact?: boolean; className?: string; tone?: "light" | "dark" }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch { /* clipboard ditolak: biarkan pengguna menyalin manual */ }
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={compact ? `${label} ${value}` : undefined}
      className={cn("inline-flex items-center gap-1.5 rounded-lg border text-sm font-bold",
        tone === "dark" ? "border-white/50 bg-transparent text-white hover:bg-white/10" : "border-line bg-white text-ink hover:bg-bg",
        compact ? "p-1.5" : "px-3 py-1.5", className)}
    >
      {done ? <Check size={14} className={tone === "dark" ? "text-yellow" : "text-success"} aria-hidden /> : <Copy size={14} aria-hidden />}
      {compact ? null : done ? "Tersalin" : label}
      <span className="sr-only" aria-live="polite">{done ? "Tersalin" : ""}</span>
    </button>
  );
}

/* ---------- Countdown (batas transfer) ---------- */
export function useCountdown(deadline: string | Date) {
  const target = new Date(deadline).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = Math.max(0, target - now);
  return { ms, h: Math.floor(ms / 3.6e6), m: Math.floor((ms % 3.6e6) / 6e4), s: Math.floor((ms % 6e4) / 1000), expired: ms === 0 };
}

export function Countdown({ deadline, className }: { deadline: string | Date; className?: string }) {
  const { h, m, s, expired } = useCountdown(deadline);
  const p = (n: number) => n.toString().padStart(2, "0");
  return (
    <span className={cn("num", className)} role="timer" aria-label={expired ? "Waktu habis" : `Sisa ${h} jam ${m} menit`}>
      {expired ? "00:00:00" : `${p(h)}:${p(m)}:${p(s)}`}
    </span>
  );
}

/** Sakelar on/off (role="switch"). Label wajib — tampil atau lewat aria-label. */
export function Switch({ checked, onChange, label, labelHidden, disabled, className }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; labelHidden?: boolean; disabled?: boolean; className?: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={labelHidden ? label : undefined} disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("inline-flex shrink-0 items-center gap-2 rounded-full text-sm disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple", className)}>
      <span aria-hidden className={cn("relative h-7 w-12 rounded-full transition-colors", checked ? "bg-purple" : "bg-line")}>
        <span className={cn("absolute top-1 size-5 rounded-full bg-white shadow transition-[left]", checked ? "left-6" : "left-1")} />
      </span>
      {labelHidden ? null : <span>{label}</span>}
    </button>
  );
}
