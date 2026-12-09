// Bentuk respons API Go (/api/v1). Sumber: apps/api/internal/http/*.go

export type Badge = "halal" | "baru" | "sisa" | "habis" | "preorder" | "libur" | "uji_kirim" | "";

export interface ProductCard {
  id: string;
  slug: string;
  name: string;
  price: number;
  stock: number;
  max_per_order: number;
  spec: string;
  halal: boolean;
  is_new: boolean;
  badge?: Badge;
  /** Pre-order aktif (dipakai saat stok 0): siap ±preorder_days hari setelah bayar. */
  preorder?: boolean;
  preorder_days?: number;
  rating_avg: number;
  rating_count: number;
  kitchen_name: string;
  kitchen_slug: string;
  kitchen_status: string;
  category_slug: string;
  image: string;
}

export interface Facet { key: string; label: string; count: number }

export interface ProductList {
  items: ProductCard[];
  total: number;
  page: number;
  per_page: number;
  kitchen_count: number;
  facets: { category: Facet[]; kitchen: Facet[]; flag: Facet[] };
}

export interface Pickup { days_short: string; days_long: string; time: string; weekdays: number[] }

export interface KitchenCard {
  slug: string;
  name: string;
  status: string;
  city: string;
  area: string;
  image: string;
  product_count: number;
  pickup: Pickup;
}

export interface Category { slug: string; name: string; image: string; product_count: number }

export interface Home { categories: Category[]; kitchens: KitchenCard[]; verification_hours: string }

export interface Review {
  id: string;
  rating: number;
  tags: string[];
  body: string;
  user_name: string;
  product_name: string;
  product_slug: string;
  arrival_temp: number | null;
  admin_reply: string | null;
  created_at: string;
}

export interface ReviewSummary { avg: number; count: number; frozen_pct: number | null; items: Review[] }

export interface ShippingRate { dest_city_id: number; dest_city: string; price: number; duration_minutes: number }

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  price: number;
  price_per_pcs: number;
  stock: number;
  max_per_order: number;
  net_weight: string;
  contents: string;
  storage_temp: string;
  shelf_life: string;
  ship_weight_grams: number;
  description: string;
  ingredients: string;
  cooking_guide: string;
  storage_guide: string;
  halal: boolean;
  halal_no: string | null;
  pirt_no: string | null;
  is_new: boolean;
  badge: Badge;
  min_order: number;
  /** Ada kalau stok 0 dan dapur menerima pre-order. */
  preorder: { days: number; max_per_order: number } | null;
  /** Dapur libur / tidak menerima pesanan: produk tampil tapi tidak bisa dibeli. */
  kitchen_off: { reason: "libur" | "tidak_menerima"; until: string | null } | null;
  rating_avg: number;
  rating_count: number;
  sold_count: number;
  images: string[];
  category: { slug: string; name: string };
  kitchen: {
    slug: string; name: string; status: string; city: string; area: string; since: string; image: string;
    pickup: Pickup; product_count: number;
  };
  shipping_rates: ShippingRate[];
  reviews: ReviewSummary;
  more_from_kitchen: ProductCard[];
}

export interface KitchenDetail {
  slug: string;
  name: string;
  status: string;
  city: string;
  area: string;
  story: string;
  short_story: string;
  labels: string[];
  since: string;
  image: string;
  product_count: number;
  rating_avg: number;
  review_count: number;
  completed_orders: number;
  has_halal: boolean;
  pickup: Pickup;
  category_counts: Facet[];
  reviews: ReviewSummary;
}

export interface Suggest {
  suggestions: { query: string; count: number }[];
  products: ProductCard[];
  popular: string[];
}

export interface City { id: number; name: string; slug: string; province: string; active: boolean; in_service_area: boolean; inactive_reason: string | null }

export interface Me {
  id: string;
  name: string;
  phone: string;
  phone_masked: string;
  email: string | null;
  refund_bank_name: string | null;
  refund_account_no: string | null;
  refund_account_name: string | null;
  member_since: string;
  password_changed_at: string | null;
  counts: { belum_bayar: number; dicek_admin: number; dikirim: number; ulasan: number; notifikasi: number };
}

export interface Address {
  id: string;
  label: string;
  recipient: string;
  phone: string;
  city_id: number;
  city: string;
  city_active: boolean;
  in_service_area: boolean;
  district: string;
  postal_code: string;
  address: string;
  courier_note: string;
  is_default: boolean;
}

export interface PendingReview {
  order_item_id: string;
  product_name: string;
  order_no: string;
  delivered_at: string | null;
  kitchen_name: string;
  product_slug: string;
  image_url: string;
}

export interface MyReview {
  id: string;
  rating: number;
  tags: string[];
  body: string;
  status: "tinjau" | "tayang" | "disembunyikan";
  created_at: string;
  product_name: string;
  product_slug: string;
  image_url: string;
}

export interface ApiErrorBody { error: { code: string; message: string; fields?: Record<string, string> } }

/* ---------- Keranjang, checkout, pembayaran (Tahap 3) ---------- */
export interface CartItem {
  product_id: string;
  slug: string;
  name: string;
  image: string;
  price: number;
  qty: number;
  stock: number;
  max_per_order: number;
  net_weight: string;
  storage_temp: string;
  selected: boolean;
  available: boolean;
  reason?: "habis" | "nonaktif" | "libur" | "kuota";
  low_stock: boolean;
  min_order: number;
  max_qty: number;
  preorder: boolean;
  preorder_days?: number;
  closed_until?: string;
  adjusted: boolean;
  line_total: number;
}

export interface CartKitchen {
  id: string;
  slug: string;
  name: string;
  city: string;
  status: string;
  pickup_days: string;
  items: CartItem[];
}

export interface CartView {
  kitchens: CartKitchen[];
  selected_qty: number;
  selected_kitchens: number;
  subtotal: number;
  total_qty: number;
}

export interface AddressSnapshot {
  id: string;
  label: string;
  recipient: string;
  phone: string;
  phone_masked: string;
  city_id: number;
  city: string;
  district: string;
  postal_code: string;
  address: string;
  courier_note: string;
}

export interface QuoteShipment {
  seq: number;
  kitchen: CartKitchen;
  weight_grams: number;
  fee: number;
  duration_minutes: number;
  ice_gel_packs: number;
  pickup_at?: string;
  ship_day_label: string;
}

export interface Quote {
  address: AddressSnapshot;
  shipments: QuoteShipment[];
  item_count: number;
  subtotal: number;
  shipping_total: number;
  total: number;
  unique_code_enabled: boolean;
  deadline_hours: number;
  banks: string[];
}

export type PaymentStatus = "menunggu_pembayaran" | "menunggu_verifikasi" | "bukti_ditolak" | "dibayar" | "kadaluarsa" | "dibatalkan";

export interface PayProof {
  id: string;
  status: "menunggu" | "diterima" | "ditolak";
  file_name: string;
  is_pdf: boolean;
  url?: string;
  sender_bank: string;
  sender_name: string;
  amount: number;
  reject_reason?: string;
  reject_note?: string;
  created_at: string;
  reviewed_at?: string;
}

export interface Payment {
  order_no: string;
  payment_status: PaymentStatus;
  display: Display;
  subtotal: number;
  shipping_total: number;
  unique_code: number;
  total_transfer: number;
  pay_deadline: string;
  created_at: string;
  paid_at?: string;
  cancelled_reason?: string;
  verification_hours: string;
  items: { product_id: string; name: string; slug: string; image: string; unit_price: number; qty: number; variant: string }[];
  shipments: { seq: number; kitchen_name: string; kitchen_city: string; fee: number; status: string }[];
  banks: { id: number; bank: string; account_no: string; account_name: string }[];
  proof: PayProof | null;
  events: { type: string; message: string; at: string }[];
  address: AddressSnapshot;
}

/* ---------- Pesanan saya, detail, notifikasi (Tahap 5) ---------- */
export type DisplayKey = "bayar" | "verifikasi" | "ditolak" | "diterima" | "dikemas" | "dikirim" | "sampai" | "selesai" | "batal";
export interface Display { key: DisplayKey; tab: string; shipped_count?: number; ship_count?: number }

export interface MyOrder {
  order_no: string;
  display: Display;
  payment_status: PaymentStatus;
  total_transfer: number;
  pay_deadline: string;
  created_at: string;
  names: string[];
  images: string[];
  item_count: number;
  ship_count: number;
  ship_statuses: string[];
  proof_at: string | null;
  next_pickup: string | null;
  delivered_at: string | null;
  arrival_temp: number | null;
  cancelled_reason?: string;
  cancelled_by?: string;
}

export interface MyOrders { items: MyOrder[]; counts: Record<string, number> }

export interface TempView { stage: "jemput" | "perjalanan" | "tiba"; temp_c: number; text: string; safe: boolean; at: string }
export interface PhotoView { kind: "dapur_segel" | "di_box" | "serah" | "diterima"; label: string; upload_id: string; url: string }

export interface ShipmentView {
  id: string;
  seq: number;
  status: "menunggu_jadwal" | "dikemas" | "dikirim" | "diterima" | "selesai" | "bermasalah" | "dibatalkan";
  kitchen_name: string;
  kitchen_slug?: string;
  kitchen_city: string;
  method: string;
  method_label: string;
  tracking_no: string | null;
  courier_name: string | null;
  courier_phone: string | null;
  pickup_at: string | null;
  slot_time?: string;
  eta: string | null;
  eta_end: string | null;
  eta_text: string;
  packed_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  completed_at: string | null;
  shipping_charged: number;
  ice_gel_packs: number;
  duration_minutes: number;
  version: number;
  temps: TempView[];
  photos: PhotoView[];
  items: { name: string; qty: number; unit_price: number; variant: string; image: string; preorder_days?: number }[];
  auto_complete_at?: string;
  /** Pre-order: status produksi dapur & target selesai produksi. */
  production_status: "menunggu" | "diproduksi" | "selesai" | null;
  produce_by: string | null;
}

export interface OrderComplaint { complaint_no: string; status: "baru" | "diproses" | "selesai" | "ditolak"; category: string; decision: string | null; created_at: string; refund_amount: number | null; seq: number; refund_status: string }
export interface OrderDetail { payment: Payment; shipments: ShipmentView[]; verified_at: string | null; complaint_window_hours: number; complaints: OrderComplaint[] }

export interface Notif {
  id: number;
  kind: string;
  tone: "warn" | "success" | "ice" | "pay" | "info";
  title: string;
  body: string;
  link: string | null;
  read_at: string | null;
  created_at: string;
}
export interface Notifs { items: Notif[]; unread: number; prefs: { whatsapp?: boolean; email?: boolean; promo?: boolean }; phone_masked: string }
