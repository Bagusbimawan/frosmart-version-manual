import { AutoNotifySettings } from "@/components/AutoNotify";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Notifikasi otomatis" };

export default async function NotifikasiPage() {
  return withPerm("bank_settings", "mengatur notifikasi otomatis", () => <AutoNotifySettings />);
}
