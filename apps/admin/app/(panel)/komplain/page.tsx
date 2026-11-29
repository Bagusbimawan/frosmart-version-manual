import { Suspense } from "react";
import { Complaints } from "@/components/Complaints";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Komplain & refund" };

export default async function KomplainPage() {
  return withPerm("complaints", "menangani komplain", () => <Suspense><Complaints /></Suspense>);
}
