import { SellerProductForm } from "@/components/seller/ProductForm";
import { SellerTitle } from "@/components/seller/Shell";

export const metadata = { title: "Ubah produk" };

export default async function EditSellerProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="max-w-[820px]">
      <SellerTitle title="Ubah produk" />
      <SellerProductForm mode={{ kind: "product", id }} />
    </div>
  );
}
