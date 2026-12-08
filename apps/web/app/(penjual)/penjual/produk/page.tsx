import Link from "next/link";
import { SellerProducts } from "@/components/seller/Products";
import { SellerTitle } from "@/components/seller/Shell";

export const metadata = { title: "Produk" };

export default function SellerProductsPage() {
  return (
    <>
      <SellerTitle title="Produk" sub="Stok dan status jual berubah langsung. Produk baru, harga, foto, dan isi lainnya tampil setelah disetujui admin."
        action={<Link href="/penjual/produk/baru" className="inline-flex h-11 items-center rounded-xl bg-purple px-4 font-bold text-white hover:bg-[#5b21b6]">+ Ajukan produk</Link>} />
      <SellerProducts />
    </>
  );
}
