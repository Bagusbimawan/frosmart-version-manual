import { ProductSubmissions } from "@/components/ProductSubmissions";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Persetujuan produk" };

export default async function PengajuanProdukPage() {
  return withPerm("products", "meninjau pengajuan produk", () => <ProductSubmissions />);
}
