import { SubmissionDetail } from "@/components/ProductSubmissions";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Tinjau pengajuan produk" };

export default async function PengajuanProdukDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withPerm("products", "meninjau pengajuan produk", () => <SubmissionDetail id={id} />);
}
