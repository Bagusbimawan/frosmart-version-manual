/** Tipe data portal penjual (/penjual) — sesuai respons API /kitchen/*. */

export interface SellerSummary {
  to_prepare: number; ready: number; on_the_way: number; live_products: number; low_stock: number;
  pending_submissions: number; rejected_recent: number; open_complaints: number;
}

export interface SellerMe {
  member: { id: string; name: string; phone: string; email: string | null; must_change_password: boolean };
  kitchen: {
    id: string; name: string; slug: string; status: "uji_kirim" | "aktif" | "nonaktif"; city: string; pic_name: string; pic_phone: string;
    pickup_address: string; image: string; payout_bank: string | null; payout_account_no: string | null; payout_account_name: string | null;
  };
  pickup_days?: { weekday: number; day: string; time: string }[];
  summary?: SellerSummary;
}

/** unit_cost = harga distributor saat pesanan dibuat (null = belum diisi admin). */
export interface SellerShipmentItem { product_name: string; variant_label: string; qty: number; unit_cost: number | null }
export interface SellerShipment {
  id: string; seq: number; status: string; pickup_at: string | null; kitchen_ready_at: string | null; shipped_at: string | null;
  delivered_at: string | null; completed_at: string | null; ice_gel_packs: number; order_no: string; ordered_at: string; paid_at: string | null;
  buyer_first_name: string; buyer_city: string; cost_value: number; cost_complete: boolean | null; items: SellerShipmentItem[];
}

export interface SellerProduct {
  id: string; name: string; slug: string; status: "draf" | "tayang" | "arsip"; price: number; distributor_price: number | null; stock: number; net_weight: string; contents: string;
  version: number; sold_count: number; category_name: string; image: string; pending_id: string; // "" = tidak ada pengajuan menunggu
  last_reject_reason: string; last_submission_status: string;
}
export interface SellerNewSubmission {
  id: string; name: string; price: number; image: string; status: "menunggu" | "ditolak"; reject_reason: string | null; created_at: string; reviewed_at: string | null;
}

/** Isian form produk (sama dengan productReq di API). */
export interface ProductPayload {
  category_id: number; name: string; description: string; ingredients: string; cooking_guide: string; storage_guide: string;
  price: number; distributor_price: number | null; stock: number; max_per_order: number; net_weight: string; contents: string; ship_weight_grams: number;
  storage_temp: string; shelf_life: string; box_size: "kecil" | "sedang" | "besar"; pirt_no: string; halal_no: string;
  status: "tayang" | "draf"; image_upload_ids: string[];
}
export interface SellerImage { upload_id: string; url: string }

export interface SellerPayout {
  period: string; label: string; running: boolean; pay_day: string; status: "siap" | "ditahan" | "dibayar" | "kosong";
  orders: number; items: number; cost_value: number; kitchen_refunds: number; kitchen_due: number | null; missing_cost?: string;
  hold_reason: string; paid_at: string | null;
}

export const SHIP_STATUS: Record<string, string> = {
  menunggu_jadwal: "Menunggu jadwal jemput", dikemas: "Dikemas", dikirim: "Dalam pengiriman", diterima: "Diterima pembeli",
  selesai: "Selesai", bermasalah: "Ada komplain", dibatalkan: "Dibatalkan",
};
