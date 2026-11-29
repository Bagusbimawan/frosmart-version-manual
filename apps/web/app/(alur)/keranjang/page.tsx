import type { Metadata } from "next";
import { CartPage } from "@/components/cart/CartPage";

export const metadata: Metadata = { title: "Keranjang" };

export default function KeranjangPage() {
  return <CartPage />;
}
