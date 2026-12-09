"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { Button, Chip, Empty, PlaceholderChip, SkeletonList, cn, rupiah, shortDateTime } from "@frosmart/ui";
import { api } from "@/lib/api-client";
import type { SellerPayout } from "@/lib/seller";

const STATUS: Record<SellerPayout["status"], [string, "success" | "yellow" | "warn" | "neutral"]> = {
  dibayar: ["Sudah dibayar", "success"], siap: ["Siap dicairkan", "yellow"], ditahan: ["Ditahan", "warn"], kosong: ["Tidak ada penjualan", "neutral"],
};

function Orders({ period }: { period: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["seller-payout-orders", period],
    queryFn: () => api<{ items: { order_no: string; completed_at: string; cost: number; cost_complete: boolean; items: number }[] }>(`/kitchen/payouts/orders?period=${period}`),
  });
  if (isLoading) return <p className="py-3 text-sm text-muted">Memuat…</p>;
  if (!data?.items.length) return <p className="py-3 text-sm text-muted">Belum ada pesanan selesai di periode ini.</p>;
  return (
    <ul className="divide-y divide-line text-sm">
      {data.items.map((o) => (
        <li key={o.order_no} className="flex flex-wrap justify-between gap-x-3 py-2">
          <span><span className="font-mono font-semibold">{o.order_no}</span> <span className="text-muted">· {o.items} barang · selesai {shortDateTime(o.completed_at)}</span></span>
          <span className="font-mono">{o.cost_complete ? rupiah(o.cost) : "—"}</span>
        </li>
      ))}
    </ul>
  );
}

export function SellerPayouts() {
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["seller-payouts"], queryFn: () => api<{ items: SellerPayout[]; placeholder: string }>("/kitchen/payouts") });
  const [open, setOpen] = useState<string | null>(null);
  if (isLoading) return <SkeletonList rows={4} />;
  if (isError || !data) return <Empty title="Gagal memuat pencairan" action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />;
  return (
    <ul className="space-y-3">
      {data.items.map((p) => {
        const [label, tone] = p.running ? ["Periode berjalan", "neutral" as const] : STATUS[p.status];
        const expanded = open === p.period;
        return (
          <li key={p.period} className="rounded-2xl border border-line bg-white">
            <button type="button" onClick={() => setOpen(expanded ? null : p.period)} aria-expanded={expanded}
              className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 p-4 text-left sm:p-5">
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{p.label}</span>
                <span className="block text-sm text-muted">{p.orders} pesanan selesai · {p.items} barang{p.paid_at ? ` · dibayar ${shortDateTime(p.paid_at)}` : ` · dibayar Senin ${new Date(p.pay_day).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}`}</span>
              </span>
              <Chip tone={tone}>{label}</Chip>
              <ChevronDown className={cn("size-5 text-muted transition-transform", expanded && "rotate-180")} aria-hidden />
            </button>
            {expanded ? (
              <div className="border-t border-line px-4 pb-4 sm:px-5">
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2 py-3 text-sm min-[480px]:grid-cols-2">
                  <div className="flex justify-between gap-3"><dt className="text-muted">Nilai harga distributor</dt><dd>{p.kitchen_due != null || !p.missing_cost ? <span className="font-mono">{rupiah(p.cost_value)}</span> : <PlaceholderChip>{data.placeholder}</PlaceholderChip>}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-muted">Refund ditanggung dapur</dt><dd className="font-mono">−{rupiah(p.kitchen_refunds)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="font-bold">Hak dapur</dt><dd className="font-mono font-bold">{p.kitchen_due != null ? rupiah(p.kitchen_due) : "—"}</dd></div>
                </dl>
                {p.missing_cost ? <p className="mb-3 rounded-xl bg-yellow-soft px-3 py-2 text-sm">Harga distributor untuk <b>{p.missing_cost}</b> belum tercatat saat pesanan dibuat. Tim Frosmart menghitung hak dapur sesuai daftar harga distributor yang disepakati.</p> : null}
                {p.status === "ditahan" && p.hold_reason ? <p className="mb-3 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">Ditahan: {p.hold_reason}</p> : null}
                <h3 className="label-mono mt-1 text-muted">Pesanan selesai</h3>
                <Orders period={p.period} />
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
