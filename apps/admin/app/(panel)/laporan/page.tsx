import { Reports } from "@/components/Finance";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Laporan & rekap" };

export default async function LaporanPage() {
  return withPerm("dashboard", "melihat laporan", (me) => <Reports canExport={me.permissions.includes("export_csv")} />);
}
