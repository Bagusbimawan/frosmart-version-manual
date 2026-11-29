import { FROSMART_WA, waLink } from "@frosmart/ui";

/** Tautan WA Frosmart untuk kendala transfer (dipakai server & client). */
export function waTransferHelp(orderNo: string) {
  return waLink(FROSMART_WA, `Halo Frosmart, saya ada kendala transfer untuk pesanan ${orderNo}.`);
}
