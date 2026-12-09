"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Snowflake } from "lucide-react";
import { Button, Chip, Empty, SkeletonList, Tabs, rupiah, shortDateTime, timeWIB, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { SHIP_STATUS, type SellerShipment } from "@/lib/seller";

const TABS = [
  { value: "siapkan", label: "Perlu disiapkan" },
  { value: "dikirim", label: "Dalam pengiriman" },
  { value: "selesai", label: "Selesai" },
];

function pickupText(s: SellerShipment) {
  if (!s.pickup_at) return "Jadwal jemput sedang diatur tim Frosmart";
  const d = new Date(s.pickup_at);
  const day = d.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Jakarta" });
  return `Dijemput ${day}, ${timeWIB(d)} WIB`;
}

function ShipmentCard({ s, tab, onChanged }: { s: SellerShipment; tab: string; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const ready = !!s.kitchen_ready_at;
  const toggle = async () => {
    setBusy(true);
    try {
      await api(`/kitchen/shipments/${s.id}/ready`, { method: "POST", body: { ready: !ready } });
      toast({ title: ready ? "Tanda siap dibatalkan" : `${s.order_no} ditandai siap dijemput` });
      onChanged();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  const qty = s.items.reduce((a, i) => a + i.qty, 0);
  return (
    <li className={`rounded-2xl border bg-white p-4 sm:p-5 ${tab === "siapkan" && !ready ? "border-purple/40" : "border-line"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-[15px] font-semibold">{s.order_no}{s.seq > 1 ? ` · kiriman ${s.seq}` : ""}</p>
          <p className="mt-0.5 text-sm text-muted">{s.buyer_first_name} · {s.buyer_city} · dibayar {s.paid_at ? shortDateTime(s.paid_at) : "-"}</p>
        </div>
        {tab === "siapkan"
          ? (ready ? <Chip tone="success"><CheckCircle2 className="size-3.5" aria-hidden />Siap dijemput {timeWIB(s.kitchen_ready_at!)}</Chip> : <Chip tone="yellow">Perlu disiapkan</Chip>)
          : <Chip tone={s.status === "bermasalah" ? "warn" : s.status === "dibatalkan" ? "neutral" : s.status === "selesai" ? "success" : "ice"}>{SHIP_STATUS[s.status] ?? s.status}</Chip>}
      </div>
      <ul className="mt-3 divide-y divide-line rounded-xl bg-bg px-3">
        {s.items.map((i, k) => (
          <li key={k} className="flex items-center justify-between gap-3 py-2 text-[15px]">
            <span className="min-w-0"><b className="font-mono">{i.qty}×</b> {i.product_name}{i.variant_label ? <span className="text-muted"> · {i.variant_label}</span> : null}</span>
            <span className="shrink-0 text-sm text-muted">{i.unit_cost != null ? rupiah(i.unit_cost * i.qty) : "—"}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="text-sm">
          {tab === "siapkan" ? <p className="font-bold">{pickupText(s)}</p> : null}
          <p className="text-muted">
            {qty} barang · nilai harga distributor {s.cost_complete === false ? "belum lengkap" : rupiah(s.cost_value)}
            {tab === "siapkan" ? <> · <Snowflake className="inline size-3.5 align-[-2px]" aria-hidden /> {s.ice_gel_packs} ice gel</> : null}
          </p>
        </div>
        {tab === "siapkan" ? (
          <Button size="md" variant={ready ? "outline" : "primary"} loading={busy} onClick={() => void toggle()} className="max-[400px]:w-full">
            {ready ? "Batalkan tanda siap" : "Tandai siap dijemput"}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function SellerOrders() {
  const router = useRouter();
  const sp = useSearchParams();
  const tab = TABS.some((t) => t.value === sp.get("tab")) ? sp.get("tab")! : "siapkan";
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["seller-orders", tab],
    queryFn: () => api<{ items: SellerShipment[] }>(`/kitchen/orders?tab=${tab}`),
    refetchInterval: 60_000,
  });
  const items = data?.items ?? [];
  return (
    <>
      <Tabs label="Status pesanan" value={tab} onChange={(v) => router.replace(v === "siapkan" ? "/penjual/pesanan" : `/penjual/pesanan?tab=${v}`, { scroll: false })}
        items={TABS.map((t) => ({ ...t, count: t.value === tab && data ? items.length : undefined }))} />
      <div className="mt-4">
        {isLoading ? <SkeletonList rows={3} />
          : isError ? <Empty title="Gagal memuat pesanan" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
          : items.length === 0 ? (
            <Empty title={tab === "siapkan" ? "Belum ada pesanan untuk disiapkan" : tab === "dikirim" ? "Tidak ada kiriman di jalan" : "Belum ada pesanan selesai"}
              description={tab === "siapkan" ? "Pesanan baru muncul di sini setelah pembayaran pembeli diverifikasi tim Frosmart." : "Riwayat 60 hari terakhir."} />
          ) : (
            <ul className="space-y-3">
              {items.map((s) => <ShipmentCard key={s.id} s={s} tab={tab} onChanged={() => { void qc.invalidateQueries({ queryKey: ["seller-orders"] }); router.refresh(); }} />)}
            </ul>
          )}
      </div>
    </>
  );
}
