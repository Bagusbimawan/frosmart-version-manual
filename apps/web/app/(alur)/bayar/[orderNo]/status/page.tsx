import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StatusPage } from "@/components/pay/StatusPage";
import { apiGet } from "@/lib/api-server";
import type { Payment } from "@/lib/types";

export const metadata: Metadata = { title: "Status pembayaran" };

export default async function BayarStatus({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  const p = await apiGet<Payment>(`/orders/${encodeURIComponent(orderNo)}/payment`);
  if (p.payment_status === "menunggu_pembayaran") redirect(`/bayar/${p.order_no}`);
  if (p.payment_status !== "menunggu_verifikasi" && p.payment_status !== "bukti_ditolak") redirect(`/pesanan/${p.order_no}`);
  return <StatusPage p={p} />;
}
