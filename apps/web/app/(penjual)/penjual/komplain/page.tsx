import { Suspense } from "react";
import { SellerComplaints } from "@/components/seller/Complaints";

export const metadata = { title: "Komplain & ulasan" };

export default function SellerComplaintsPage() {
  return <Suspense><SellerComplaints /></Suspense>;
}
