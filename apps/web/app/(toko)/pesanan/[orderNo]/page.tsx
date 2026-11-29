import type { Metadata } from "next";
import { OrderDetailView } from "@/components/orders/OrderDetail";
import { apiGet } from "@/lib/api-server";
import type { OrderDetail } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ orderNo: string }> }): Promise<Metadata> {
  const { orderNo } = await params;
  return { title: orderNo.toUpperCase() };
}

export default async function PesananDetail({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  const d = await apiGet<OrderDetail>(`/orders/${encodeURIComponent(orderNo)}`);
  return <OrderDetailView d={d} />;
}
