import { FROSMART_WA, waLink } from "@frosmart/ui";

/** Tautan WA resmi Frosmart dengan teks awal (dipakai server & client). */
export function waFrosmart(text: string) {
  return waLink(FROSMART_WA, text);
}

/** Kendala transfer untuk satu pesanan. */
export function waTransferHelp(orderNo: string) {
  return waFrosmart(`Halo Frosmart, saya ada kendala transfer untuk pesanan ${orderNo}.`);
}

/** Pertanyaan umum soal pesanan. */
export function waOrderHelp(orderNo: string) {
  return waFrosmart(`Halo Frosmart, saya ada pertanyaan soal pesanan ${orderNo}.`);
}
