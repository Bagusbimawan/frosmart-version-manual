import Image from "next/image";
import { NoAccess } from "@frosmart/ui";
import { apiGet, can, requireAdmin } from "@/lib/api-server";
import type { AdminOrder } from "@/lib/types";
import { PrintButton } from "./print";
import { withBase } from "@/lib/base-path";

export const metadata = { title: "Label kiriman" };

/** Label per kiriman (A6 landscape kecil), ditempel di box berpendingin. Cetak dari browser. */
export default async function LabelPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const me = await requireAdmin();
  if (!can(me, "shipments")) return <NoAccess roleLabel={me.role_label} what="mencetak label kiriman" title="Tidak punya akses" />;
  const { orderNo } = await params;
  const d = await apiGet<AdminOrder>(`/orders/${encodeURIComponent(orderNo.toUpperCase())}`);
  const ships = d.shipments.filter((s) => s.status !== "dibatalkan");
  return (
    <div className="min-h-dvh bg-white p-6 print:p-0">
      <div className="mb-4 flex items-center gap-3 print:hidden">
        <PrintButton />
        <p className="text-sm text-muted">{ships.length} label · satu per kiriman. Gunting di garis putus-putus.</p>
      </div>
      <div className="grid gap-4">
        {ships.map((s) => (
          <section key={s.seq} className="break-inside-avoid border-2 border-dashed border-ink/40 p-5 [page-break-inside:avoid]" style={{ width: "148mm" }}>
            <div className="flex items-center justify-between border-b-2 border-ink pb-2">
              <Image src={withBase("/brand/logo-full.png")} alt="Frosmart" width={120} height={30} className="h-7 w-auto" />
              <span className="font-mono text-[18px] font-bold">BEKU −18 °C</span>
            </div>
            <div className="mt-3 flex items-baseline justify-between font-mono">
              <span className="text-[20px] font-bold">{d.order.order_no}</span>
              <span className="text-[16px]">Kiriman {s.seq}/{d.shipments.length}</span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-4 text-[14px]">
              <div>
                <p className="label-mono">Dari</p>
                <p className="font-bold">{s.kitchen_name}</p>
                <p>{s.kitchen_city}</p>
              </div>
              <div>
                <p className="label-mono">Kepada</p>
                <p className="font-bold">{d.address.recipient} · {d.address.phone_masked}</p>
                <p>{d.address.address}, {d.address.city} {d.address.postal_code}</p>
                {d.address.courier_note ? <p className="mt-1 italic">Catatan: {d.address.courier_note}</p> : null}
              </div>
            </div>
            <div className="mt-3 border-t border-ink/30 pt-2 text-[13px]">
              <p>{s.items.map((it) => `${it.qty}× ${it.name}`).join(" · ")}</p>
              <p className="mt-1 font-mono">Ice gel {s.ice_gel_packs} pak · Resi: {s.tracking_no ?? "________________"}</p>
            </div>
            <p className="mt-3 text-center font-mono text-[12px] font-bold">JANGAN DIBALIK · SEGERA MASUK FREEZER</p>
          </section>
        ))}
      </div>
    </div>
  );
}
