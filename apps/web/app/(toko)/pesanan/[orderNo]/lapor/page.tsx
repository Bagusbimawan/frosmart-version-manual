import type { Metadata } from "next";
import { ComplaintForm, type ComplaintFormData } from "@/components/orders/ComplaintForm";
import { apiGet } from "@/lib/api-server";

export const metadata: Metadata = { title: "Laporkan masalah" };

export default async function LaporPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  const d = await apiGet<ComplaintFormData>(`/orders/${encodeURIComponent(orderNo)}/complaint-form`);
  return <ComplaintForm d={d} />;
}
