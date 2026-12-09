/** Format kecil khusus portal penjual (semua WIB). */

const TZ = "Asia/Jakarta";
const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const BULAN_PANJANG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const HARI = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];

function parts(d: Date | string) {
  const x = typeof d === "string" ? new Date(d.length === 10 ? `${d}T00:00:00+07:00` : d) : d;
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false })
    .formatToParts(x);
  const g = (t: string) => p.find((v) => v.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  return { y: Number(g("year")), m: Number(g("month")) - 1, d: Number(g("day")), hh: g("hour").replace("24", "00"), mm: g("minute"), wd };
}

/** 25 Nov */
export const dayMonth = (d: Date | string) => { const p = parts(d); return `${p.d} ${BULAN[p.m]}`; };
/** 25 Nov 2026 */
export const dateShort = (d: Date | string) => { const p = parts(d); return `${p.d} ${BULAN[p.m]} ${p.y}`; };
/** 25 Nov 08.40 */
export const dayMonthTime = (d: Date | string) => { const p = parts(d); return `${p.d} ${BULAN[p.m]} ${p.hh}.${p.mm}`; };
/** 08.40 */
export const hhmm = (d: Date | string) => { const p = parts(d); return `${p.hh}.${p.mm}`; };
/** Rabu, 25 Nov 2026 */
export const longDay = (d: Date | string) => { const p = parts(d); return `${HARI[p.wd]}, ${p.d} ${BULAN[p.m]} ${p.y}`; };
/** Oktober 2026 */
export const monthYear = (d: Date | string) => { const p = parts(d); return `${BULAN_PANJANG[p.m]} ${p.y}`; };
/** YYYY-MM-DD (WIB) */
export const isoDay = (d: Date | string) => { const p = parts(d); return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`; };
/** Hari ISO (1 = Senin … 7 = Minggu), sama dengan jadwal jemput di API. */
export const weekdayWIB = (d: Date | string = new Date()) => parts(d).wd || 7;
export const hourWIB = (d: Date | string = new Date()) => Number(parts(d).hh);

export function greeting(d = new Date()) {
  const h = hourWIB(d);
  return h < 11 ? "pagi" : h < 15 ? "siang" : h < 18 ? "sore" : "malam";
}

/** Rp5,5 jt · Rp820 rb · Rp0 */
export function rupiahShort(n: number) {
  if (Math.abs(n) >= 1_000_000) return `Rp${(n / 1_000_000).toFixed(1).replace(/\.0$/, "").replace(".", ",")} jt`;
  if (Math.abs(n) >= 1_000) return `Rp${Math.round(n / 1000)} rb`;
  return `Rp${n}`;
}

/** "1 jam 28 mnt" sampai waktu target (atau "" kalau sudah lewat). */
export function untilText(target: Date, now = new Date()) {
  const m = Math.round((target.getTime() - now.getTime()) / 60000);
  if (m <= 0) return "";
  const h = Math.floor(m / 60);
  return h ? `${h} jam ${m % 60} mnt` : `${m} mnt`;
}

/** Waktu jemput hari ini (WIB) dari jadwal "11:00". */
export function todayAt(time: string, now = new Date()) {
  return new Date(`${isoDay(now)}T${time.slice(0, 5).replace(".", ":")}:00+07:00`);
}

const HARI_PENDEK = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
/** "Senin–Sabtu pukul 11.00" dari jadwal jemput. */
export function pickupSummary(days: { weekday: number; time: string }[]) {
  if (!days.length) return "";
  // Jadwal API: 1 = Senin … 7 = Minggu; HARI di sini berindeks 0 = Minggu.
  const wds = days.map((d) => d.weekday % 7).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const times = Array.from(new Set(days.map((d) => d.time.slice(0, 5).replace(":", "."))));
  const consecutive = wds.every((w, i) => i === 0 || (w - wds[i - 1]! + 7) % 7 === 1);
  const range = wds.length > 2 && consecutive ? `${HARI[wds[0]!]}–${HARI[wds[wds.length - 1]!]}` : wds.map((w) => HARI_PENDEK[w]).join(", ");
  return `${range} pukul ${times.join("/")}`;
}
export { HARI_PENDEK };
