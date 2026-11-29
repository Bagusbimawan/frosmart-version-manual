import type { Metadata } from "next";
import { CheckoutPage } from "@/components/cart/CheckoutPage";
import { apiGet } from "@/lib/api-server";
import type { Address } from "@/lib/types";

export const metadata: Metadata = { title: "Checkout" };

export default async function Checkout() {
  const a = await apiGet<{ items: Address[] }>("/me/addresses");
  return <CheckoutPage addresses={a.items} />;
}
