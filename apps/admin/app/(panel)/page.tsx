import { NoAccess } from "@frosmart/ui";
import { Dashboard } from "@/components/Dashboard";
import { apiGet, can, requireAdmin } from "@/lib/api-server";
import type { Dashboard as D } from "@/lib/types";

export default async function DashboardPage() {
  const me = await requireAdmin();
  if (!can(me, "dashboard")) return <div className="p-8"><NoAccess roleLabel={me.role_label} what="melihat dashboard" title="Tidak punya akses" /></div>;
  const d = await apiGet<D>("/dashboard");
  return <Dashboard initial={d} />;
}
