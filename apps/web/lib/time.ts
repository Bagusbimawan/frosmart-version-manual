const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** "2 bulan lalu", "3 hari lalu", "baru saja". */
export function relativeTime(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "baru saja";
  const units: [number, string][] = [[31536000, "tahun"], [2592000, "bulan"], [604800, "minggu"], [86400, "hari"], [3600, "jam"], [60, "menit"]];
  for (const [sec, label] of units) if (s >= sec) return `${Math.floor(s / sec)} ${label} lalu`;
  return "baru saja";
}

/** "19 Nov" (WIB) */
export function dayMonthWIB(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000);
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}`;
}
