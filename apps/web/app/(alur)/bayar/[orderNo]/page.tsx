import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TransferPage } from "@/components/pay/TransferPage";
import { apiGet, getMe } from "@/lib/api-server";
import type { Payment } from "@/lib/types";

export const metadata: Metadata = { title: "Pembayaran" };

export default async function Bayar({ params, searchParams }: { params: Promise<{ orderNo: string }>; searchParams: Promise<{ ganti?: string }> }) {
  const [{ orderNo }, { ganti }] = await Promise.all([params, searchParams]);
  const [p, me] = await Promise.all([apiGet<Payment>(`/orders/${encodeURIComponent(orderNo)}/payment`), getMe()]);
  const replacing = p.payment_status === "menunggu_verifikasi" && ganti === "1";
  if (p.payment_status === "menunggu_verifikasi" && !replacing) redirect(`/bayar/${p.order_no}/status`);
  if (!["menunggu_pembayaran", "bukti_ditolak", "menunggu_verifikasi"].includes(p.payment_status)) redirect(`/pesanan/${p.order_no}`);
  return <TransferPage p={p} defaultName={me?.name ?? ""} replacing={replacing} />;
}
