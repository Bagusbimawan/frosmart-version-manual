export interface ApiErrorBody { error: { code: string; message: string; fields?: Record<string, string> } }

export type Permission =
  | "dashboard" | "verify_payment" | "shipments" | "cancel_refund" | "complaints" | "buyers_reviews"
  | "products" | "kitchens" | "payouts" | "shipping_config" | "bank_settings" | "admin_accounts" | "export_csv";

export interface AdminMe {
  id: string;
  name: string;
  email: string;
  role: "owner" | "ops" | "catalog";
  role_label: string;
  permissions: Permission[];
}

export interface Badges {
  verify: number; verify_stale: number; orders: number; complaints: number; applications: number; reviews: number; submissions: number;
  /** Portal penjual: pengajuan pencairan, perubahan profil dapur, kendala kiriman dari dapur. */
  payout_requests: number; kitchen_profiles: number; kitchen_issues: number;
  /** Turunan di klien: pendaftaran dapur + perubahan profil. */
  kitchens?: number;
}

export interface WaDraft { template_key: string; phone: string; text: string; entity: string; entity_id: string }

export interface Bank { id: number; bank: string; account_no: string; account_name: string }

export interface QueueItem {
  kind: "cek_bukti" | "atur_kirim" | "isi_suhu" | "ingatkan_bayar";
  order_no: string;
  buyer_name: string;
  buyer_phone: string;
  total_transfer: number;
  at: string;
  pay_deadline: string;
  seq: number;
  wa?: WaDraft;
}

export interface PickupToday {
  id: string; name: string; city: string; time: string;
  packages: number; not_booked: number; with_resi: number; packed: number;
}

export interface Dashboard {
  today: string;
  verify_waiting: number;
  verify_oldest_minutes: number;
  need_courier: number;
  first_pickup: string;
  in_transit: number;
  in_transit_no_temp: number;
  paid_today_sum: number;
  paid_today_count: number;
  new_orders_today: number;
  avg_verify_minutes: number;
  open_complaints: number;
  complaint_due: string | null;
  new_applications: number;
  queue: QueueItem[];
  pickups: PickupToday[];
}

export interface ProofItem {
  id: string;
  order_no: string;
  buyer_name: string;
  total: number;
  amount: number;
  diff: number;
  wait_minutes: number;
  stale: boolean;
  created_at: string;
  reviewed_at?: string;
  ship_count: number;
  dest_bank?: string;
}

export interface ProofList { items: ProofItem[]; waiting: number; banks: Bank[]; reject_reasons: string[] }

export interface ProofDetail {
  proof: {
    id: string; status: "menunggu" | "diterima" | "ditolak" | "diganti"; sender_bank: string; sender_name: string; amount: number;
    created_at: string; reviewed_at: string | null; reviewed_by: string | null; reject_reason: string | null; reject_note: string | null;
    mutation_checked: boolean; url: string; is_pdf: boolean; dest_bank: string | null; wait_minutes: number;
  };
  order: {
    order_no: string; total: number; subtotal: number; shipping_total: number; unique_code: number; payment_status: string;
    pay_deadline: string; deadline_text: string; remaining_text: string; created_at: string; paid_at: string | null;
    ship_count: number; buyer_name: string; buyer_phone: string;
  };
  banks: Bank[];
  reject_reasons: string[];
  viewers: { name: string; since: string }[];
  wa: { diterima: WaDraft; ditolak: WaDraft };
}

/* ---------- Pesanan & pengiriman (Tahap 5) ---------- */
export type ShipTab = "perlu_kurir" | "dikemas" | "dikirim" | "diterima" | "selesai" | "dibatalkan";

export interface ShipRow {
  id: string; seq: number; status: string; pickup_at: string | null; tracking_no: string | null; shipping_charged: number;
  order_no: string; payment_status: string; paid_at: string; ship_count: number; kitchen_id: string; kitchen_name: string;
  kitchen_city: string; buyer_name: string; dest_city: string; item_count: number; slot: string; kitchen_ready_at: string | null; kitchen_issue: string; production_status: "menunggu" | "diproduksi" | "selesai" | null;
}
export interface ShipList {
  items: ShipRow[];
  counts: { perlu_kurir: number; dikemas: number; dikirim: number; diterima: number };
  kitchens: { id: string; name: string }[];
}

export interface TempView { stage: "jemput" | "perjalanan" | "tiba"; temp_c: number; text: string; safe: boolean; at: string }
export interface PhotoView { kind: "dapur_segel" | "di_box" | "serah" | "diterima"; label: string; upload_id: string; url: string }
export interface ShipmentView {
  id: string; seq: number; status: string; kitchen_name: string; kitchen_city: string; method: string; method_label: string;
  tracking_no: string | null; courier_name: string | null; courier_phone: string | null; pickup_at: string | null; slot_time?: string;
  eta: string | null; eta_end: string | null; eta_text: string; packed_at: string | null; kitchen_ready_at?: string | null; shipped_at: string | null; delivered_at: string | null;
  shipping_charged: number; courier_cost_actual?: number | null; ice_gel_packs: number; duration_minutes: number; internal_note?: string;
  version: number; temps: TempView[]; photos: PhotoView[]; items: { name: string; qty: number; unit_price: number; variant: string; image: string; preorder_days?: number }[];
  production_status: "menunggu" | "diproduksi" | "selesai" | null; produce_by: string | null;
  /** Dari portal penjual: checklist kemas, suhu, foto segel, kendala, catatan untuk dapur. */
  kitchen?: { checklist: Record<string, boolean>; pack_temp_c: number | null; sealed_photo_url: string; issue: string | null; issue_at: string | null; issue_resolved_at: string | null; note: string };
}

export interface AdminOrder {
  order: {
    order_no: string; payment_status: string; display: { key: string; tab: string; shipped_count?: number; ship_count?: number };
    subtotal: number; shipping_total: number; unique_code: number; total_transfer: number; pay_deadline: string; paid_at: string | null;
    verified_by: string | null; created_at: string; cancelled_reason: string | null; completed_at: string | null; courier_cost_actual: number;
  };
  buyer: { name: string; phone: string; phone_masked: string; email: string | null; since: string; orders: number; cancelled: number;
    refund_bank: string | null; refund_account_no: string | null; refund_account_name: string | null };
  address: { recipient: string; phone: string; phone_masked: string; city: string; district: string; postal_code: string; address: string; courier_note: string };
  shipments: ShipmentView[];
  events: { id: number; type: string; actor_type: string; message: string; at: string; actor_name: string }[];
  notes: { id: number; body: string; created_at: string; admin_name: string }[];
  refunds: { id: string; amount: number; status: string; liable_party: string; created_at: string }[];
  proof: null | { id: string; status: string; amount: number; sender_bank: string; sender_name: string; dest_bank: string | null; created_at: string;
    reviewed_at: string | null; reviewed_by: string | null; url: string; is_pdf: boolean; size_bytes: number };
  cancel_reasons: string[];
  wa_update: WaDraft;
  wa_shipped: Record<string, WaDraft>;
}

/* ---------- Komplain, refund, pembeli, ulasan (Tahap 6) ---------- */
export type ComplaintStatus = "baru" | "diproses" | "selesai" | "ditolak";
export interface ComplaintRow {
  id: string; complaint_no: string; status: ComplaintStatus; category: string; due_at: string; created_at: string;
  decision: string | null; cause: string | null; order_no: string; buyer_name: string; products: string; refund_status: string;
}
export interface CancelRefund { id: string; amount: number; status: string; created_at: string; liable_party: string; order_no: string; buyer_name: string; cancelled_reason: string | null }
export interface ComplaintList { items: ComplaintRow[]; counts: { baru: number; diproses: number }; causes: string[]; cancel_refunds: CancelRefund[] }

export interface ComplaintDetail {
  complaint: {
    no: string; status: ComplaintStatus; category: string; message: string; temp_reported: number | null; created_at: string; due_at: string;
    decision: string | null; liable_party: string | null; cause: string | null; decision_note: string | null; reply_message: string;
    refund_amount: number | null; decided_by: string | null; decided_at: string | null; closed_at: string | null; photos: string[];
  };
  order: { order_no: string; seq: number };
  buyer: { name: string; phone: string; phone_masked: string; refund_bank: string | null; refund_account_no: string | null; refund_account_name: string | null };
  shipment: { kitchen_name: string; courier_name: string | null; courier_phone_masked: string; duration_minutes: number; actual_minutes: number | null;
    ice_gel_packs: number; ice_gel_standard: number; temps: { stage: string; text: string; temp_c: number; safe: boolean; at: string }[]; hot_in_transit: boolean };
  items: { id: string; name: string; qty: number; unit_price: number; affected: boolean }[];
  full_amount: number;
  /** Kronologi yang diminta admin dari dapur lewat portal penjual. */
  kitchen_chronology: { request: string | null; requested_at: string | null; due_at: string | null; response: string | null; responded_at: string | null; photos: string[] };
  refund: null | { id: string; amount: number; status: string; liable_party: string; transferred_at: string | null };
  banks: Bank[];
  causes: string[];
  liable_parties: Record<string, string>;
  suggest_message: string;
}

export interface RefundDetail { id: string; amount: number; status: string; order_no: string; buyer_name: string; to_account: { bank?: string; account_no?: string; account_name?: string }; banks: Bank[]; created_at: string; liable_party: string }

export interface BuyerRow {
  id: string; name: string; phone: string; phone_masked: string; email: string | null; status: string; blocked_reason: string | null; created_at: string;
  city: string; orders: number; spent: number; last_order_at: string | null; cancelled: number; open_complaint: boolean;
}
export interface BuyerDetail {
  id: string; name: string; phone: string; phone_masked: string; email: string | null; status: string; blocked_reason: string | null; since: string;
  address_count: number; default_city: string; orders: number; expired: number; cancelled: number; complaints: number; avg_pay_minutes: number;
  admin_note: string; recent_orders: { order_no: string; total: number; at: string; display: { key: string } }[];
}

export interface ReviewRow {
  id: string; rating: number; tags: string[]; body: string; status: "tinjau" | "tayang" | "disembunyikan"; flag_reason: string | null;
  admin_reply: string | null; created_at: string; user_name: string; product_name: string; kitchen_name: string; product_image: string; photos: string[];
}
export interface ReviewList { items: ReviewRow[]; counts: { tinjau: number; tayang: number; disembunyikan: number }; kitchens: { id: string; name: string }[] }

/* ---------- Data master (Tahap 7) ---------- */
export interface ProductRow { id: string; name: string; slug: string; status: "draf" | "tayang" | "arsip"; price: number; stock: number; net_weight: string; contents: string; version: number; category_name: string; kitchen_name: string; kitchen_id: string; image: string }
export interface Option { id: string | number; name: string; city?: string }
export interface ProductList { items: ProductRow[]; categories: Option[]; kitchens: Option[] }
export interface Product {
  id: string; kitchen_id: string; category_id: number; name: string; slug: string; description: string; ingredients: string; cooking_guide: string;
  storage_guide: string; price: number; distributor_price: number | null; stock: number; max_per_order: number; net_weight: string; contents: string; ship_weight_grams: number;
  storage_temp: string; shelf_life: string; box_size: string; halal_certified: boolean; pirt_no: string | null; halal_no: string | null;
  status: "draf" | "tayang" | "arsip"; version: number; updated_at: string;
  min_order?: number; preorder_enabled?: boolean; preorder_days?: number; preorder_weekly_quota?: number | null; preorder_max_per_order?: number;
}
export interface ProductDetail { product: Product; images: { upload_id: string; url: string }[] }
