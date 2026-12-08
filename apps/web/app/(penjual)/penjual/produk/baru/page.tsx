import { SellerProductForm } from "@/components/seller/ProductForm";
import { SellerTitle } from "@/components/seller/Shell";

export const metadata = { title: "Ajukan produk" };

export default function NewSellerProductPage() {
  return (
    <div className="max-w-[820px]">
      <SellerTitle title="Ajukan produk baru" />
      <SellerProductForm mode={{ kind: "new" }} />
    </div>
  );
}
