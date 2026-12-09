"use client";

import { useSearchParams } from "next/navigation";
import { Button, Empty, SkeletonList } from "@frosmart/ui";
import { ShipmentLabel } from "./Label";
import { useShipmentsForLabel } from "./Orders";

/** Halaman cetak label: satu label per kiriman, 2 kolom di kertas A4. */
export function LabelSheet({ kitchenName }: { kitchenName: string }) {
  const sp = useSearchParams();
  const id = sp.get("id");
  const tab = id ? (sp.get("tab") ?? "kemas") : (sp.get("tab") ?? "semua");
  const all = useShipmentsForLabel(tab === "semua" ? "semua" : tab);
  const items = all?.filter((s) => !id || s.id === id) ?? null;
  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="font-heading text-[28px]">Cetak label</h1>
          <p className="text-muted">Tempel di sisi atas box. Alamat lengkap tidak dicetak — dipegang admin & kurir.</p>
        </div>
        <Button onClick={() => window.print()} disabled={!items?.length}>Cetak</Button>
      </div>
      {items === null ? <SkeletonList rows={2} /> : items.length === 0 ? <Empty title="Tidak ada label" description="Belum ada kiriman yang perlu dikemas atau siap dijemput." /> : (
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 print:grid-cols-2 print:gap-4">
          {items.map((s) => <ShipmentLabel key={s.id} s={s} kitchenName={kitchenName} className="break-inside-avoid border border-ink/20 shadow-none" />)}
        </div>
      )}
    </div>
  );
}
