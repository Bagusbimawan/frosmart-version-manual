import { cn, type ChipTone } from "@frosmart/ui";
import type { Display, ShipmentView } from "@/lib/types";

/** Label chip status pesanan: [desktop, mobile, tone]. */
export function displayChip(d: Display, cancelledBy?: string): [string, string, ChipTone] {
  switch (d.key) {
    case "bayar": return ["Menunggu pembayaran", "Menunggu bayar", "yellow"];
    case "verifikasi": return ["Menunggu verifikasi", "Dicek admin", "purple"];
    case "ditolak": return ["Bukti ditolak", "Bukti ditolak", "warn"];
    case "diterima": return ["Pembayaran diterima · diproses dapur", "Diproses dapur", "success"];
    case "dikemas": return ["Dikemas dapur", "Dikemas", "ice"];
    case "dikirim": return [`Dikirim · ${d.shipped_count ?? 1} dari ${d.ship_count ?? 1}`, `Dikirim · ${d.shipped_count ?? 1}/${d.ship_count ?? 1}`, "ice"];
    case "sampai": return ["Sudah sampai", "Sudah sampai", "success"];
    case "selesai": return ["Selesai", "Selesai", "neutral"];
  }
  return [cancelledBy === "sistem" ? "Dibatalkan · lewat batas transfer" : "Dibatalkan", "Dibatalkan", "warn"];
}

/** Chip status per kiriman di daftar barang. */
export function shipmentChip(s: ShipmentView, payKey: string): string {
  switch (s.status) {
    case "menunggu_jadwal":
      return payKey === "bayar" ? "Menunggu pembayaran" : payKey === "verifikasi" ? "Menunggu verifikasi" : payKey === "ditolak" ? "Menunggu bukti baru" : "Diteruskan ke dapur";
    case "dikemas": return "Dikemas";
    case "dikirim": return "Dikirim";
    case "diterima": return "Sampai";
    case "selesai": return "Selesai";
    case "bermasalah": return "Sedang dicek";
  }
  return "Dibatalkan";
}

export const btnBase = "inline-flex items-center justify-center rounded-[11px] px-5 font-bold";
export const btnPrimary = cn(btnBase, "h-11 bg-purple text-white hover:bg-[#5b21b6]");
export const btnOutline = cn(btnBase, "h-11 border border-ink/80 bg-white hover:bg-bg");
export const btnWa = cn(btnBase, "h-11 bg-wa-dark text-white hover:brightness-95");
