import { Suspense } from "react";
import { Reviews } from "@/components/Buyers";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Pembeli & ulasan" };

export default async function Page() {
  return withPerm("buyers_reviews", "melihat pembeli dan ulasan", () => <Suspense><Reviews /></Suspense>);
}
