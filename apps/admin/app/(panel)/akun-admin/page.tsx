import { AdminAccounts } from "@/components/Finance";
import { withPerm } from "@/components/Guard";

export const metadata = { title: "Akun admin" };

export default async function AkunAdminPage() {
  return withPerm("admin_accounts", "mengelola akun admin", (me) => <AdminAccounts meId={me.id} />);
}
