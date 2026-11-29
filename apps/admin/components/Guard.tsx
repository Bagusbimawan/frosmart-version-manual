import { NoAccess } from "@frosmart/ui";
import Link from "next/link";
import { can, requireAdmin } from "@/lib/api-server";
import type { AdminMe, Permission } from "@/lib/types";

/** Halaman tanpa izin → "Tidak punya akses" (Admin-Kondisi #10). API tetap menolak dengan 403. */
export async function withPerm(perm: Permission, what: string, render: (me: AdminMe) => React.ReactNode) {
  const me = await requireAdmin();
  if (!can(me, perm)) {
    return (
      <div className="px-4 py-16 sm:px-8">
        <NoAccess roleLabel={me.role_label} what={what} title={perm === "bank_settings" || perm === "admin_accounts" || perm === "payouts" || perm === "shipping_config" ? "Halaman ini khusus Pemilik" : "Tidak punya akses"}
          back={<Link href="/" className="inline-flex h-11 items-center rounded-[11px] border border-ink/80 bg-white px-4 font-bold">Kembali ke Dashboard</Link>} />
      </div>
    );
  }
  return render(me);
}
