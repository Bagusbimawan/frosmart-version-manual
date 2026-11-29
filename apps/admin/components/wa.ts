"use client";

import { api } from "@/lib/api-client";
import type { WaDraft } from "@/lib/types";

/** Catat klik tombol WA sebagai "WA dibuka" (bukan "terkirim"). Gagal mencatat tidak menghalangi admin. */
export function logWa(d: WaDraft) {
  void api("/wa-logs", { method: "POST", body: { template_key: d.template_key, phone: d.phone, text: d.text, entity: d.entity, entity_id: d.entity_id } }).catch(() => undefined);
}
