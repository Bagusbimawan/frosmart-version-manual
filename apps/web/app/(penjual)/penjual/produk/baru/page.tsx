import Link from "next/link";
import { SellerProductForm } from "@/components/seller/ProductForm";
import { SellerTitle } from "@/components/seller/Shell";

export const metadata = { title: "Ajukan produk" };

export default function NewSellerProductPage() {
  return (
    <div>
      <SellerTitle title="Ajukan produk baru" crumb={<><Link href="/penjual/produk" className="font-bold text-purple">Produk &amp; stok</Link> <span className="text-muted">/ Ajukan produk baru</span></>} />
      <SellerProductForm mode={{ kind: "new" }} />
    </div>
  );
}
