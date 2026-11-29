import { PaymentSettings } from "@/components/Settings";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Rekening & aturan pembayaran" };

export default async function RekeningPage() {
  return withPerm("bank_settings", "mengubah rekening dan aturan pembayaran", () => <PaymentSettings />);
}
