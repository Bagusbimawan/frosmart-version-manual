import { Categories } from "@/components/Categories";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Kategori" };

export default async function KategoriPage() {
  return withPerm("products", "mengubah kategori", () => <Categories />);
}
