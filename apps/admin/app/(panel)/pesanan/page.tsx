import { Suspense } from "react";
import { OrdersBoard } from "@/components/OrdersBoard";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Pesanan & pengiriman" };

export default async function PesananPage() {
  return withPerm("shipments", "mengatur pesanan dan pengiriman", () => <Suspense><OrdersBoard /></Suspense>);
}
