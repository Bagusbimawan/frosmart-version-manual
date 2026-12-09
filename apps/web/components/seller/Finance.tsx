"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Chip, ConfirmDialog, Empty, PlaceholderChip, SkeletonList, cn, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import type { SellerFinance, SellerPayoutRequest } from "@/lib/seller";
import { Thumb } from "./Home";
import { Panel, SellerTitle } from "./Shell";
import { dayMonth, dayMonthTime } from "./fmt";

function ReqChip({ r }: { r: SellerPayoutRequest }) {
  if (r.status === "dibayar") return <Chip tone="success">Dibayar {r.paid_at ? dayMonth(r.paid_at) : ""}</Chip>;
  if (r.status === "ditolak") return <Chip tone="danger">Ditolak</Chip>;
  return <Chip tone="yellow">Diajukan</Chip>;
}

const shortRef = (ref: string) => ref.replace(/^ORD-\d+-/, "ORD-…");

export function SellerFinanceView() {
  const qc = useQueryClient();
  const toast = useToast();
  const sp = useSearchParams();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["seller-finance"], queryFn: () => api<SellerFinance>("/kitchen/finance") });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (sp.get("ajukan") && data) setConfirm(true); }, [sp, data]);

  const proof = async (id: string) => {
    try {
      const r = await api<{ url: string }>(`/kitchen/payout-requests/${id}/proof`);
      window.open(r.url, "_blank", "noopener");
    } catch (e) {
      toast({ tone: "error", title: "Bukti belum bisa dibuka", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
  };
  const request = async () => {
    setBusy(true);
    try {
      const r = await api<{ request_no: string; amount: number }>("/kitchen/payout-requests", { method: "POST" });
      toast({ title: `Pengajuan ${r.request_no} terkirim`, description: `${rupiah(r.amount)} diproses admin maks. 1×24 jam kerja.` });
      setConfirm(false);
      void qc.invalidateQueries({ queryKey: ["seller-finance"] });
      void qc.invalidateQueries({ queryKey: ["seller-home"] });
    } catch (e) {
      toast({ tone: "error", title: "Pengajuan belum terkirim", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) return <SkeletonList rows={5} />;
  if (isError || !data) return <Empty title="Laporan belum termuat" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />;
  const b = data.balance;
  const active = data.requests.find((r) => r.status === "diajukan");
  const canRequest = !active && b.available >= b.min_request;
  const why = active ? `Pengajuan ${active.request_no} sedang diproses.` : b.available < b.min_request ? `Minimal pengajuan ${rupiah(b.min_request)}.` : "";
  const bank = data.bank.account_no
    ? <span className="font-mono">{data.bank.bank} · {data.bank.account_no} · a.n. {data.bank.account_name}</span>
    : <PlaceholderChip>[BANK · NO. REKENING · A.N.]</PlaceholderChip>;
  const maxDay = Math.max(1, ...data.daily.map((d) => d.qty));
  const totalWeek = data.daily.reduce((s, d) => s + d.qty, 0);
  const peak = data.daily.reduce((m, d) => (d.qty > m ? d.qty : m), 0);
  const ajukan = (cls?: string) => (
    <Button className={cls} disabled={!canRequest} onClick={() => setConfirm(true)} title={why || undefined}>Ajukan pencairan</Button>
  );

  return (
    <>
      <SellerTitle title="Pencairan & laporan"
        sub={<span className="max-lg:hidden">Kamu dibayar sesuai harga distributor yang disepakati. Ajukan pencairan kapan saja dari saldo yang sudah bisa dicairkan.</span>}
        action={<div className="max-lg:hidden">{ajukan("h-12 px-6")}</div>} />

      {b.items_without_cost ? (
        <p role="status" className="mb-4 rounded-xl bg-yellow-soft px-4 py-3 text-[14px]">
          {b.items_without_cost} item dari pesanan selesai belum punya harga distributor <PlaceholderChip>[HARGA DISTRIBUTOR]</PlaceholderChip> dan belum masuk saldo. Admin akan melengkapinya.
        </p>
      ) : null}

      {/* HP: kartu saldo gelap */}
      <section className="mb-4 rounded-[24px] bg-purple-dark p-6 text-white lg:hidden">
        <p className="label-mono text-[13px] font-semibold text-yellow">SALDO BISA DICAIRKAN</p>
        <p className="mt-2 font-heading text-[36px] leading-tight">{rupiah(b.available)}</p>
        <p className="mt-1 text-white/80">{b.completed_orders} pesanan selesai · harga distributor</p>
        <Button className="mt-5 h-12 w-full bg-yellow text-ink hover:bg-yellow/90" disabled={!canRequest} onClick={() => setConfirm(true)}>Ajukan pencairan</Button>
        {why ? <p className="mt-2 text-[13px] text-white/70">{why}</p> : null}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-5">
        <div className="rounded-[18px] border border-line bg-white p-5 max-lg:hidden">
          <p className="text-[14px] text-muted">Bisa dicairkan</p>
          <p className="mt-1 font-heading text-[32px] leading-tight text-success">{rupiah(b.available)}</p>
          <p className="text-[13px] text-muted">dari {b.completed_orders} pesanan selesai</p>
        </div>
        <div className="rounded-[18px] border border-line bg-white p-5">
          <p className="text-[14px] text-muted">Tertahan</p>
          <p className="mt-1 font-heading text-[26px] leading-tight text-warn lg:text-[32px]">{rupiah(b.held)}</p>
          <p className="text-[13px] text-muted">pesanan belum selesai / komplain</p>
        </div>
        <div className="rounded-[18px] border border-line bg-white p-5">
          <p className="text-[14px] text-muted">Sedang diproses</p>
          <p className="mt-1 font-heading text-[26px] leading-tight text-purple lg:text-[32px]">{rupiah(b.processing)}</p>
          <p className="text-[13px] text-muted">{active ? `${active.request_no} · diajukan ${dayMonthTime(active.requested_at)}` : "belum ada pengajuan aktif"}</p>
        </div>
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5 max-lg:contents">
          <Panel title={<><span className="lg:hidden">Mutasi terakhir</span><span className="max-lg:hidden">Mutasi saldo</span></>} id="mutasi-h" className="max-lg:order-2"
            action={<a href="/api/v1/kitchen/finance/ledger.csv" className="text-[15px] font-bold text-purple underline max-lg:hidden">Unduh CSV</a>}>
            {data.ledger.length ? (
              <ul className="divide-y divide-line">
                {data.ledger.map((l, i) => (
                  <li key={`${l.ref}-${i}`} className="grid grid-cols-[1fr_auto] items-center gap-3 py-3 lg:grid-cols-[170px_1fr_auto]">
                    <span className="font-mono text-[14px] font-semibold max-lg:hidden">{l.ref}</span>
                    <span className="min-w-0">
                      <span className="block font-semibold lg:font-bold"><span className="lg:hidden">{shortRef(l.ref)}</span><span className="max-lg:hidden">{l.description}</span></span>
                      <span className="text-[14px] text-muted">{l.kind === "refund" ? "Refund ditanggung dapur" : `Selesai ${l.at ? dayMonth(l.at) : ""}`}{!l.complete ? " · ada item tanpa harga distributor" : ""}</span>
                    </span>
                    <span className={cn("font-mono text-[16px] font-semibold", l.amount < 0 && "text-danger")}>{l.amount < 0 ? `−${rupiah(-l.amount)}` : rupiah(l.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="py-3 text-muted">Belum ada mutasi. Saldo bertambah setelah pesanan berstatus Selesai.</p>}
            <p className="mt-2 text-[13px] text-muted">Saldo dihitung dengan <b className="text-ink">harga distributor</b> × jumlah pak dari pesanan berstatus Selesai.</p>
          </Panel>

          <Panel title={<><span className="lg:hidden">Riwayat</span><span className="max-lg:hidden">Riwayat pengajuan</span></>} id="riwayat-h" className="max-lg:order-1">
            {data.requests.length ? (
              <ul className="divide-y divide-line">
                {data.requests.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                    <span className="font-mono text-[14px] font-semibold max-lg:hidden">{r.request_no}</span>
                    <span className="text-muted max-lg:hidden">diajukan {dayMonthTime(r.requested_at)}</span>
                    <span className="min-w-0 lg:hidden">
                      <span className="block font-mono text-[17px] font-semibold">{rupiah(r.amount)}</span>
                      <span className="text-[14px] text-muted">{r.request_no} · {dayMonthTime(r.requested_at)}</span>
                    </span>
                    <span className="ml-auto font-mono text-[16px] font-semibold max-lg:hidden">{rupiah(r.amount)}</span>
                    <ReqChip r={r} />
                    {r.has_proof ? <button type="button" onClick={() => void proof(r.id)} className="font-bold text-purple underline">Bukti</button> : null}
                    {r.status === "ditolak" && r.reject_reason ? <p className="w-full text-[14px] text-danger">{r.reject_reason}</p> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="py-3 text-muted">Belum pernah mengajukan pencairan.</p>}
          </Panel>
        </div>

        <div className="space-y-5 max-lg:hidden">
          <Panel title="Aturan pencairan" id="aturan-h">
            <ul className="divide-y divide-line text-[15px]">
              <li className="py-2.5">• Saldo masuk setelah pesanan <b>Selesai</b> (2 hari setelah diterima pembeli tanpa komplain).</li>
              <li className="py-2.5">• Minimal pengajuan {rupiah(b.min_request)}, satu pengajuan aktif dalam satu waktu.</li>
              <li className="py-2.5">• Admin memproses maks. 1×24 jam kerja, lalu mengirim bukti transfer lewat WA.</li>
              <li className="py-2.5">• Refund yang ditanggung dapur mengurangi saldo.</li>
              <li className="py-2.5">• Transfer hanya ke rekening terdaftar {bank}. Ganti rekening lewat admin.</li>
            </ul>
          </Panel>
          <Panel title="Pak terjual per hari" id="harian-h" action={<span className="text-[14px] text-muted">{totalWeek} pak · 7 hari</span>}>
            <div className="flex h-[170px] items-end gap-3 border-b border-line px-1 pt-6" role="img"
              aria-label={`Pak terjual 7 hari terakhir: ${data.daily.map((d) => `${dayMonth(d.date)} ${d.qty}`).join(", ")}`}>
              {data.daily.map((d) => (
                <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="font-mono text-[12px] text-muted">{d.qty}</span>
                  <span className={cn("w-full rounded-t-md", d.qty === peak && peak > 0 ? "bg-purple" : "bg-[#C9B6F2]")} style={{ height: `${Math.max(2, (d.qty / maxDay) * 120)}px` }} />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-3 px-1">
              {data.daily.map((d) => <span key={d.date} className="flex-1 text-center font-mono text-[12px] text-muted">{dayMonth(d.date)}</span>)}
            </div>
          </Panel>
          <Panel title="Terlaris minggu ini" id="laris-h">
            {data.top.length ? (
              <ul className="divide-y divide-line">
                {data.top.map((t) => (
                  <li key={t.product_id} className="grid grid-cols-[44px_1fr_auto_120px] items-center gap-3 py-2.5">
                    <Thumb src={t.image} />
                    <span className="font-semibold">{t.name}</span>
                    <span className="font-mono">{t.qty} pak</span>
                    <span className="text-right font-bold">{t.value ? rupiah(t.value) : <PlaceholderChip>[HARGA DISTRIBUTOR]</PlaceholderChip>}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="py-3 text-muted">Belum ada penjualan 7 hari terakhir.</p>}
            <p className="mt-2 text-[13px] text-muted">Nilai = harga distributor × pak</p>
          </Panel>
        </div>
      </div>

      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => void request()} loading={busy} title="Ajukan pencairan?" confirmLabel="Ajukan pencairan">
        <p>Seluruh saldo <b>{rupiah(b.available)}</b> diajukan dan ditransfer ke rekening terdaftar:</p>
        <p className="mt-2">{bank}</p>
        <p className="mt-2 text-sm text-muted">Admin memproses maks. 1×24 jam kerja dan mengirim bukti transfer lewat WhatsApp.</p>
      </ConfirmDialog>
    </>
  );
}
