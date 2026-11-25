import { MyReviews } from "@/components/account/Reviews";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { apiGet } from "@/lib/api-server";
import type { MyReview, PendingReview } from "@/lib/types";

export const metadata = { title: "Ulasan saya" };

export default async function UlasanSayaPage() {
  const r = await apiGet<{ pending: PendingReview[]; sent: MyReview[]; tags: string[] }>("/me/reviews");
  return (
    <>
      <MobileBackHeader title="Ulasan saya" backHref="/akun" />
      <MyReviews pending={r.pending} sent={r.sent} tags={r.tags} />
    </>
  );
}
