import type { Metadata } from "next";
import { TrackView } from "@/components/orders/Track";
import { apiGet } from "@/lib/api-server";
import type { OrderDetail } from "@/lib/types";

export const metadata: Metadata = { title: "Lacak pengiriman" };

export default async function LacakPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  const d = await apiGet<OrderDetail>(`/orders/${encodeURIComponent(orderNo)}`);
  return <TrackView d={d} />;
}
