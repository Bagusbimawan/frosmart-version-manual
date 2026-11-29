import { OrderDetailAdmin } from "@/components/OrderDetail";
import { withPerm } from "@/components/Guard";

export async function generateMetadata({ params }: { params: Promise<{ orderNo: string }> }) {
  return { title: (await params).orderNo.toUpperCase() };
}

export default async function PesananDetail({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  return withPerm("shipments", "melihat detail pesanan", () => <OrderDetailAdmin orderNo={orderNo.toUpperCase()} />);
}
