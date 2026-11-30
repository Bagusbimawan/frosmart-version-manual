import { Payouts } from "@/components/Finance";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Pencairan dapur" };

export default async function PencairanPage() {
  return withPerm("payouts", "mengelola pencairan dapur", () => <Payouts />);
}
