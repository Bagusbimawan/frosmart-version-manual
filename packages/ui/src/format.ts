// Format tampilan Frosmart. Harus sama dengan apps/api/internal/domain/format.go.

/** Rp255.137 — titik ribuan, tanpa desimal. */
export function rupiah(n: number): string {
  const abs = Math.abs(Math.round(n));
  const s = abs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (n < 0 ? "−Rp" : "Rp") + s;
}

/** Pisahkan 3 digit terakhir nominal transfer untuk disorot: ["Rp255.", "137"]. */
export function splitUniqueDigits(n: number): [string, string] {
  const full = rupiah(n);
  return [full.slice(0, -3), full.slice(-3)];
}

export const SAFE_TEMP_MAX = -15;

/** −19,2 °C — minus Unicode, koma desimal. */
export function temp(c: number): string {
  const s = Math.abs(c).toFixed(1).replace(".", ",");
  return `${c < 0 ? "−" : ""}${s} °C`;
}

export const isTempSafe = (c: number) => c <= SAFE_TEMP_MAX;

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

function wibParts(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "numeric", day: "numeric",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => Number(f.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute") };
}

const pad = (n: number) => n.toString().padStart(2, "0");

/** 24 Nov 2026, 14.12 WIB */
export function dateTimeWIB(d: Date | string): string {
  const p = wibParts(d);
  return `${p.d} ${BULAN[p.m - 1]} ${p.y}, ${pad(p.h)}.${pad(p.min)} WIB`;
}

/** 24 Nov · 14.12 (riwayat status) */
export function shortDateTime(d: Date | string): string {
  const p = wibParts(d);
  return `${p.d} ${BULAN[p.m - 1]} · ${pad(p.h)}.${pad(p.min)}`;
}

const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

/** Rabu, 25 Nov 2026 · 14.12 WIB (batas transfer) */
export function deadlineWIB(d: Date | string): string {
  const p = wibParts(d);
  const wd = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
  return `${HARI[wd]}, ${p.d} ${BULAN[p.m - 1]} ${p.y} · ${pad(p.h)}.${pad(p.min)} WIB`;
}

/** 25 Nov · 14.12 WIB (versi pendek untuk mobile) */
export function deadlineShortWIB(d: Date | string): string {
  return `${shortDateTime(d)} WIB`;
}

/** 14.12 */
export function timeWIB(d: Date | string): string {
  const p = wibParts(d);
  return `${pad(p.h)}.${pad(p.min)}`;
}

/** 0838-7935-7540 dari 6283879357540 */
export function phoneDisplay(p: string): string {
  const local = p.replace(/^62/, "0");
  return local.replace(/^(\d{4})(\d{4})(\d+)$/, "$1-$2-$3");
}

export const FROSMART_WA = "6283879357540";

/** Isi template WA: {nama} {no_pesanan} … */
export function fillTemplate(tpl: string, vars: Record<string, string | undefined>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

/** https://wa.me/62xxxx?text=… */
export function waLink(phone: string, text?: string): string {
  const num = phone.replace(/\D/g, "").replace(/^0/, "62");
  return `https://wa.me/${num}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
