import { Kitchens } from "@/components/Kitchens";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Dapur mitra" };

export default async function DapurPage() {
  return withPerm("kitchens", "mengelola dapur mitra", () => <Kitchens />);
}
