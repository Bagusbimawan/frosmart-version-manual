import { ShippingSettings } from "@/components/Settings";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Ongkir, area & jadwal" };

export default async function PengirimanPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab = "ongkir" } = await searchParams;
  return withPerm("shipping_config", "mengubah ongkir, area, dan jadwal", () => <ShippingSettings tab={["ongkir", "jadwal", "permintaan"].includes(tab) ? tab : "ongkir"} />);
}
