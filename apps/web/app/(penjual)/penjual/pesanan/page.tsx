import { Suspense } from "react";
import { SellerOrders } from "@/components/seller/Orders";
import { SellerTitle } from "@/components/seller/Shell";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Pesanan masuk" };

export default async function SellerOrdersPage() {
  const me = (await getSellerMe())!;
  return (
    <>
      <SellerTitle title="Pesanan masuk" sub={<span className="max-lg:hidden">Hanya pesanan yang pembayarannya sudah diverifikasi admin.</span>}
        action={<a href="/penjual/pesanan/label?tab=semua" target="_blank" className="inline-flex h-12 items-center rounded-xl border border-line bg-white px-5 font-bold max-lg:hidden">Cetak semua label</a>} />
      <Suspense><SellerOrders kitchenName={me.kitchen.name} /></Suspense>
    </>
  );
}
