import { Suspense } from "react";
import { SellerOrders } from "@/components/seller/Orders";
import { SellerTitle } from "@/components/seller/Shell";

export const metadata = { title: "Pesanan" };

export default function SellerOrdersPage() {
  return (
    <>
      <SellerTitle title="Pesanan" sub="Kemas pesanan sebelum jam jemput, lalu tandai siap dijemput. Kurir berpendingin dipesan tim Frosmart." />
      <Suspense><SellerOrders /></Suspense>
    </>
  );
}
