import { Suspense } from "react";
import { LabelSheet } from "@/components/seller/LabelSheet";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Cetak label" };

export default async function LabelPage() {
  const me = (await getSellerMe())!;
  return <Suspense><LabelSheet kitchenName={me.kitchen.name} /></Suspense>;
}
