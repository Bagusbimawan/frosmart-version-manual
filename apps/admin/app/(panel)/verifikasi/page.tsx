import { Suspense } from "react";
import { VerifyView } from "@/components/Verify";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Verifikasi pembayaran" };

export default async function VerifikasiPage() {
  return withPerm("verify_payment", "memverifikasi pembayaran", () => <Suspense><VerifyView /></Suspense>);
}
