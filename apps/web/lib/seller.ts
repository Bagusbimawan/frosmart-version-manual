/** Tipe data portal penjual (/penjual) — sesuai respons API /kitchen/*. */

export interface SellerSummary {
  to_prepare: number; ready: number; on_the_way: number; live_products: number; low_stock: number;
  pending_submissions: number; rejected_recent: number; open_complaints: number;
}

export interface SellerNotifyPrefs { new_order: boolean; low_stock: boolean; payout_paid: boolean; review: boolean }

export interface SellerMe {
  member: { id: string; name: string; phone: string; email: string | null; must_change_password: boolean; last_login_at: string | null; last_login_ua: string };
  kitchen: {
    id: string; name: string; slug: string; status: "uji_kirim" | "aktif" | "nonaktif"; city: string; pic_name: string; pic_phone: string;
    pickup_address: string; image: string; payout_bank: string | null; payout_account_no: string | null; payout_account_name: string | null;
    story: string; since: string | null; pirt_no: string | null; halal_no: string | null;
    accepting_orders: boolean; closed_from: string | null; closed_until: string | null; closed_reason: string;
    low_stock_threshold: number; notify_prefs: SellerNotifyPrefs;
    pending_story: string | null; pending_image: string; profile_submitted_at: string | null; profile_reject_reason: string | null;
  };
  pickup_days?: { weekday: number; day: string; time: string }[];
  summary?: SellerSummary;
  badges?: { orders: number; products: number; complaints: number };
}

/** unit_cost = harga distributor saat pesanan dibuat (null = belum diisi admin). */
export interface SellerShipmentItem {
  shipment_id: string; product_id: string; product_name: string; variant_label: string; qty: number; unit_cost: number | null;
  preorder_days: number | null; image: string;
}
export type PackChecklist = Partial<Record<"beku" | "box" | "segel" | "foto", boolean>>;
export interface SellerShipment {
  id: string; seq: number; status: string; pickup_at: string | null; kitchen_ready_at: string | null; shipped_at: string | null;
  delivered_at: string | null; completed_at: string | null; ice_gel_packs: number; order_no: string; ordered_at: string; paid_at: string | null;
  buyer_first_name: string; buyer_city: string; cost_value: number; cost_complete: boolean | null; items: SellerShipmentItem[];
  production_status: "menunggu" | "diproduksi" | "selesai" | null; produce_by: string | null; pack_checklist: PackChecklist | null;
  pack_temp_c: number | null; kitchen_issue: string | null; kitchen_issue_at: string | null; kitchen_note: string; packed_at: string | null;
  sealed_photo_upload_id: string | null; sealed_photo_url: string; shipment_count: number; packs: number;
}
export interface SellerTabCounts { kemas: number; preorder: number; siap: number; dikirim: number; kendala: number }

export interface SellerDashboard {
  to_pack: number; ready: number; preorders: number; preorder_qty: number; preorder_first: string; preorder_last: string; issues: number;
  rating_avg: number; rating_count: number; open_complaints: number; complaints_need_reply: number; low_stock_names: string; low_stock: number;
  pending_submissions: number; rejected_recent: number;
}
export interface SellerBalance { available: number; held: number; processing: number; completed_orders: number; items_without_cost: number; min_request: number }
export interface SellerNews { id: number; kind: string; title: string; body: string; link: string | null; created_at: string }
export interface SellerPayoutRequest {
  id: string; request_no: string; amount: number; status: "diajukan" | "dibayar" | "ditolak"; requested_at: string; paid_at: string | null;
  reject_reason: string | null; rejected_at: string | null; has_proof: boolean;
}
export interface SellerHome {
  dashboard: SellerDashboard; balance: SellerBalance; active_request: SellerPayoutRequest | null;
  pickup: SellerShipment[]; preorders: SellerShipment[]; prep: { name: string; qty: number; unit: string }[]; news: SellerNews[];
}
export interface SellerLedgerRow { kind: "pesanan" | "refund"; ref: string; at: string | null; description: string; amount: number; complete: boolean }
export interface SellerFinance {
  balance: SellerBalance; ledger: SellerLedgerRow[]; requests: SellerPayoutRequest[];
  daily: { date: string; qty: number }[]; top: { product_id: string; name: string; qty: number; value: number; image: string }[];
  bank: { bank: string | null; account_no: string | null; account_name: string | null };
}
export interface SellerActivity { id: number; product_id: string | null; actor_type: "dapur" | "admin" | "sistem"; actor_name: string; message: string; created_at: string }
export interface SellerComplaintRow {
  id: string; complaint_no: string; category: string; status: string; message: string; created_at: string; kitchen_request: string | null;
  kitchen_due_at: string | null; kitchen_responded_at: string | null; decision: string | null; liable_party: string | null;
  order_no: string; seq: number; products: string;
}
export interface SellerComplaint extends SellerComplaintRow {
  temp_reported_c: number | null; packed_at: string | null; kitchen_ready_at: string | null; sealed_photo_url: string; buyer_photos: string[];
  kitchen_requested_at: string | null; kitchen_response: string | null; kitchen_response_photos: string[];
}
export interface SellerReview { id: string; rating: number; tags: string[]; body: string; admin_reply: string | null; created_at: string; product_name: string; buyer_first_name: string }

export interface SellerProduct {
  id: string; name: string; slug: string; status: "draf" | "tayang" | "arsip"; price: number; distributor_price: number | null; stock: number; net_weight: string; contents: string;
  version: number; sold_count: number; category_name: string; image: string; pending_id: string; // "" = tidak ada pengajuan menunggu
  last_reject_reason: string; last_submission_status: string; storage_temp: string; min_order: number;
  preorder_enabled: boolean; preorder_days: number; preorder_weekly_quota: number | null; preorder_max_per_order: number;
}
export interface SellerNewSubmission {
  id: string; name: string; price: number; image: string; status: "menunggu" | "ditolak"; reject_reason: string | null; created_at: string; reviewed_at: string | null;
}

/** Isian form produk (sama dengan productReq di API). */
export interface ProductPayload {
  category_id: number; name: string; description: string; ingredients: string; cooking_guide: string; storage_guide: string;
  price: number; distributor_price: number | null; stock: number; max_per_order: number; net_weight: string; contents: string; ship_weight_grams: number;
  storage_temp: string; shelf_life: string; box_size: "kecil" | "sedang" | "besar"; pirt_no: string; halal_no: string;
  status: "tayang" | "draf"; image_upload_ids: string[]; min_order: number;
  preorder?: { enabled: boolean; days: number; weekly_quota: number | null; max_per_order: number };
}
export interface SellerImage { upload_id: string; url: string }

export const SHIP_STATUS: Record<string, string> = {
  menunggu_jadwal: "Menunggu jadwal jemput", dikemas: "Dikemas", dikirim: "Dalam pengiriman", diterima: "Diterima pembeli",
  selesai: "Selesai", bermasalah: "Ada komplain", dibatalkan: "Dibatalkan",
};
