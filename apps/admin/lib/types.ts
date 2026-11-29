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

export interface Badges { verify: number; verify_stale: number; orders: number; complaints: number; applications: number; reviews: number }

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
