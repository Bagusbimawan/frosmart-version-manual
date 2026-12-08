import { SellerProductForm } from "@/components/seller/ProductForm";
import { SellerTitle } from "@/components/seller/Shell";

export const metadata = { title: "Pengajuan produk" };

export default async function SellerSubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="max-w-[820px]">
      <SellerTitle title="Pengajuan produk baru" />
      <SellerProductForm mode={{ kind: "submission", id }} />
    </div>
  );
}
