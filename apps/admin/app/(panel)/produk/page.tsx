import { Products } from "@/components/Products";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Produk" };

export default async function ProdukPage() {
  return withPerm("products", "mengubah produk", () => <Products />);
}
