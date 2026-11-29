import { ProductForm } from "@/components/Products";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Edit produk" };

export default async function ProdukEdit({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withPerm("products", "mengubah produk", () => <ProductForm id={id} />);
}
