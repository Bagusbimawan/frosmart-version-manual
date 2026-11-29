"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ConfirmDialog, useCountdown, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";

/** "Batalkan pesanan" sebelum transfer (dialog konfirmasi). */
export function CancelOrderButton({ orderNo, className }: { orderNo: string; className?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button variant="outline" className={className} onClick={() => setOpen(true)}>Batalkan pesanan</Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} tone="danger" loading={busy} title={`Batalkan ${orderNo}?`} confirmLabel="Ya, batalkan"
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/orders/${orderNo}/cancel`, { method: "POST" });
            setOpen(false);
            toast({ title: "Pesanan dibatalkan", description: "Stok dikembalikan ke dapur. Tidak ada dana terpotong." });
            router.refresh();
          } catch (e) {
            toast({ tone: "error", title: "Belum bisa dibatalkan", description: e instanceof ApiError ? e.message : "Coba lagi." });
          } finally {
            setBusy(false);
          }
        }}>
        Pesanan dibatalkan dan stok dikembalikan ke dapur. Kalau kamu sudah terlanjur transfer, jangan batalkan — unggah buktinya saja.
      </ConfirmDialog>
    </>
  );
}

/** "Pesanan diterima" (per kiriman yang sedang diantar) atau "Pesanan diterima, sesuai" (semua sudah sampai). */
export function ConfirmReceivedButton({ orderNo, seq, all, label, className, block }: {
  orderNo: string; seq?: number; all?: boolean; label: string; className?: string; block?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Button className={className} block={block} onClick={() => setOpen(true)}>{label}</Button>
      <ConfirmDialog open={open} onClose={() => setOpen(false)} loading={busy} confirmLabel="Ya, sudah diterima"
        title={all ? "Pesanan diterima dengan baik?" : `Kiriman ${seq} sudah diterima?`}
        requireCheck="Produk masih beku dan jumlahnya sesuai"
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(all ? `/orders/${orderNo}/complete` : `/orders/${orderNo}/shipments/${seq ?? 0}/received`, { method: "POST" });
            setOpen(false);
            toast({ title: all ? "Pesanan selesai" : "Terima kasih sudah mengonfirmasi", description: all ? "Beri ulasan supaya dapur UMKM makin berkembang." : "Ada masalah? Laporkan dalam 2×24 jam." });
            router.refresh();
          } catch (e) {
            toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
          } finally {
            setBusy(false);
          }
        }}>
        {all ? "Setelah dikonfirmasi, pesanan selesai dan tidak bisa dilaporkan lagi." : "Cek dulu: produk masih beku, kemasan tidak bocor, dan jumlah sesuai. Ada masalah? Pilih “Laporkan masalah”."}
      </ConfirmDialog>
    </>
  );
}

/** Hitung mundur batas transfer: "sisa 23 : 41 : 08". */
export function DeadlineCountdown({ deadline }: { deadline: string }) {
  const { h, m, s, expired } = useCountdown(deadline);
  const p = (n: number) => n.toString().padStart(2, "0");
  return (
    <span role="timer" suppressHydrationWarning className="num text-[14px] font-semibold text-warn">
      <span suppressHydrationWarning>{expired ? "waktu habis" : `sisa ${p(h)} : ${p(m)} : ${p(s)}`}</span>
    </span>
  );
}
