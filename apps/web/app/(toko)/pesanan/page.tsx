import type { Metadata } from "next";
import { OrderList } from "@/components/orders/OrderList";
import { apiGet, getMe } from "@/lib/api-server";
import type { MyOrders } from "@/lib/types";

export const metadata: Metadata = { title: "Pesanan saya" };

export default async function PesananPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const { tab = "semua", q = "" } = await searchParams;
  const qs = new URLSearchParams({ ...(tab !== "semua" ? { tab } : {}), ...(q ? { q } : {}) });
  const [data, me] = await Promise.all([apiGet<MyOrders>(`/orders${qs.size ? `?${qs}` : ""}`), getMe()]);
  return <OrderList data={data} tab={tab} q={q} unread={me?.counts.notifikasi ?? 0} />;
}
