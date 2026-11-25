// Bentuk respons API Go (/api/v1). Sumber: apps/api/internal/http/*.go

export type Badge = "halal" | "baru" | "sisa" | "habis" | "uji_kirim" | "";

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

export interface City { id: number; name: string; slug: string; active: boolean; in_service_area: boolean; inactive_reason: string | null }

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
  counts: { belum_bayar: number; dicek_admin: number; dikirim: number; ulasan: number };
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
