import { ApplicationDetail } from "@/components/Kitchens";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Pengajuan dapur" };

export default async function PengajuanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return withPerm("kitchens", "mengelola pengajuan dapur", () => <ApplicationDetail id={id} />);
}
