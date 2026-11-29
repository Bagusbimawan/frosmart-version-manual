"use client";

import { useQuery } from "@tanstack/react-query";
import { Empty, SkeletonList } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { AdminOrder } from "@/lib/types";
import { ShipmentForm } from "./ShipmentForm";
import { MobileTop } from "./Shell";

/** AM3 Update kiriman (mobile, foto langsung dari kamera). Di desktop tampil sebagai form biasa. */
export function ShipmentUpdatePage({ orderNo, seq }: { orderNo: string; seq: number }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["order", orderNo], queryFn: () => api<AdminOrder>(`/orders/${orderNo}`) });
  const s = data?.shipments.find((x) => x.seq === seq);
  return (
    <>
      <MobileTop back="/pesanan" title={`Kiriman ${seq}/${data?.shipments.length ?? "…"} · ORD-…${orderNo.slice(-4)}`} />
      {isLoading ? <div className="p-4"><SkeletonList rows={4} /></div> : error || !data || !s ? (
        <Empty className="m-4 rounded-2xl border border-line bg-white" title="Kiriman tidak ditemukan" description={error instanceof ApiError ? error.message : ""} />
      ) : (
        <>
          <div className="sm:hidden"><ShipmentForm d={data} s={s} mobile /></div>
          <div className="hidden px-8 py-7 sm:block"><ShipmentForm d={data} s={s} /></div>
        </>
      )}
    </>
  );
}
