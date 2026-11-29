import { ShipmentUpdatePage } from "@/components/ShipmentUpdatePage";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Update kiriman" };

export default async function KirimanPage({ params }: { params: Promise<{ orderNo: string; n: string }> }) {
  const { orderNo, n } = await params;
  return withPerm("shipments", "mengubah pengiriman", () => <ShipmentUpdatePage orderNo={orderNo.toUpperCase()} seq={Number(n) || 1} />);
}
