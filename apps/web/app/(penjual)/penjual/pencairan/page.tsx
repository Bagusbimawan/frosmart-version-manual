import { Suspense } from "react";
import { SellerFinanceView } from "@/components/seller/Finance";

export const metadata = { title: "Pencairan & laporan" };

export default function SellerFinancePage() {
  return <Suspense><SellerFinanceView /></Suspense>;
}
