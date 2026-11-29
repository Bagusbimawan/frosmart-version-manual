const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

function wib(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(date);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  return { y: Number(g("year")), m: Number(g("month")), d: Number(g("day")), h: g("hour"), min: g("minute"), wd };
}

/** Selasa, 24 Nov 2026 */
export function dayLong(d: Date | string) {
  const p = wib(d);
  return `${HARI[p.wd]}, ${p.d} ${BULAN[p.m - 1]} ${p.y}`;
}

/** RABU, 25 NOV */
export function weekdayDateUpper(d: Date | string) {
  const p = wib(d);
  return `${HARI[p.wd]}, ${p.d} ${BULAN[p.m - 1]}`.toUpperCase();
}

/** 14.31 */
export function timeWIB(d: Date | string) {
  const p = wib(d);
  return `${p.h}.${p.min}`;
}

/** 24/11/2026 14.31 */
export function dateSlash(d: Date | string) {
  const p = wib(d);
  return `${String(p.d).padStart(2, "0")}/${String(p.m).padStart(2, "0")}/${p.y} ${p.h}.${p.min}`;
}

/** 42 mnt / 2 jam 5 mnt (long: "42 menit") */
export function minutesText(m: number, long = false) {
  const unit = long ? "menit" : "mnt";
  if (m < 60) return `${m} ${unit}`;
  const h = Math.floor(m / 60);
  return `${h} jam${m % 60 ? ` ${m % 60} ${unit}` : ""}`;
}

/** Rp2,9jt / Rp850rb */
export function rupiahShort(n: number) {
  if (n >= 1_000_000) return `Rp${(n / 1_000_000).toFixed(1).replace(".", ",").replace(",0", "")}jt`;
  if (n >= 1_000) return `Rp${Math.round(n / 1000)}rb`;
  return `Rp${n}`;
}
