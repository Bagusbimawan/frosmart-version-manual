import { ProductForm } from "@/components/Products";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Tambah produk" };

export default async function ProdukBaru() {
  return withPerm("products", "menambah produk", () => <ProductForm />);
}
