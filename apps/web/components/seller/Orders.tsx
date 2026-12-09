"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Plus } from "lucide-react";
import { Button, Chip, ConfirmDialog, Dialog, Empty, Field, SkeletonList, cn, inputClass, rupiah, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { uploadFile } from "@/lib/upload";
import { SHIP_STATUS, type PackChecklist, type SellerShipment, type SellerTabCounts } from "@/lib/seller";
import { PROD_LABEL, Thumb, shipRef } from "./Home";
import { ShipmentLabel } from "./Label";
import { InfoNote } from "./Shell";
import { dayMonth, dayMonthTime, hhmm } from "./fmt";

type Tab = "kemas" | "preorder" | "siap" | "dikirim" | "selesai" | "kendala";
const TABS: { value: Tab; label: string; short: string; count?: keyof SellerTabCounts }[] = [
  { value: "kemas", label: "Perlu dikemas", short: "Kemas", count: "kemas" },
  { value: "preorder", label: "Pre-order", short: "Pre-order", count: "preorder" },
  { value: "siap", label: "Siap dijemput", short: "Siap", count: "siap" },
  { value: "dikirim", label: "Dikirim", short: "Dikirim", count: "dikirim" },
  { value: "selesai", label: "Selesai", short: "Selesai" },
  { value: "kendala", label: "Ada kendala", short: "Kendala", count: "kendala" },
];
const CHECKS: { key: keyof PackChecklist; label: (s: SellerShipment) => string }[] = [
  { key: "beku", label: () => "Produk dalam kondisi beku keras (≤ −18 °C)" },
  { key: "box", label: (s) => `Masuk box berpendingin + ${s.ice_gel_packs} ice gel` },
  { key: "segel", label: () => "Box disegel & label ditempel" },
  { key: "foto", label: () => "Foto paket tersegel diunggah" },
];

function shipChip(s: SellerShipment, tab: Tab) {
  if (s.kitchen_issue && tab === "kendala") return <Chip tone="danger">Kendala</Chip>;
  if (tab === "preorder" && s.production_status) return <Chip tone={PROD_LABEL[s.production_status]![1]}>{PROD_LABEL[s.production_status]![0].replace(" produksi", "")}</Chip>;
  if (s.status === "menunggu_jadwal" || s.status === "dikemas") return s.kitchen_ready_at ? <Chip tone="success">Siap</Chip> : <Chip tone="yellow">Kemas</Chip>;
  return <Chip tone={s.status === "selesai" ? "neutral" : "ice"}>{SHIP_STATUS[s.status] ?? s.status}</Chip>;
}

function groupLabel(s: SellerShipment, tab: Tab) {
  if (tab === "preorder") return s.produce_by ? `PRODUKSI SELESAI ${dayMonth(s.produce_by).toUpperCase()}` : "PRE-ORDER";
  if (tab === "dikirim" || tab === "selesai") return "";
  return s.pickup_at ? `JEMPUT ${dayMonth(s.pickup_at).toUpperCase()} · ${hhmm(s.pickup_at)}` : "JADWAL JEMPUT DIATUR ADMIN";
}

export function SellerOrders({ kitchenName }: { kitchenName: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const tab = (TABS.some((t) => t.value === sp.get("tab")) ? sp.get("tab") : "kemas") as Tab;
  const selected = sp.get("id");
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["seller-orders", tab],
    queryFn: () => api<{ items: SellerShipment[]; counts: SellerTabCounts }>(`/kitchen/orders?tab=${tab}`),
    refetchInterval: 60_000,
  });
  const go = (next: { tab?: Tab; id?: string | null }) => {
    const q = new URLSearchParams();
    q.set("tab", next.tab ?? tab);
    const id = next.id === undefined ? selected : next.id;
    if (id) q.set("id", id);
    router.replace(`/penjual/pesanan?${q}`, { scroll: false });
  };
  const items = data?.items ?? [];
  const current = items.find((s) => s.id === selected) ?? null;
  // Desktop: pilih otomatis kiriman pertama.
  const active = current ?? items[0] ?? null;

  const groups: { label: string; items: SellerShipment[] }[] = [];
  for (const s of items) {
    const l = groupLabel(s, tab);
    const g = groups.find((x) => x.label === l);
    if (g) g.items.push(s);
    else groups.push({ label: l, items: [s] });
  }

  return (
    <>
      <div role="tablist" aria-label="Status kiriman" className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:px-0">
        {TABS.map((t) => {
          const n = t.count ? data?.counts[t.count] : undefined;
          const on = t.value === tab;
          return (
            <button key={t.value} role="tab" aria-selected={on} onClick={() => go({ tab: t.value, id: null })}
              className={cn("h-11 shrink-0 rounded-full border px-4 text-[15px] font-semibold", on ? "border-purple-dark bg-purple-dark text-white" : "border-line bg-white text-ink hover:border-ink/30")}>
              <span className="lg:hidden">{t.short}</span><span className="max-lg:hidden">{t.label}</span>{n ? ` · ${n}` : ""}
            </button>
          );
        })}
      </div>

      {isLoading ? <SkeletonList rows={3} /> : isError || !data ? (
        <Empty title="Pesanan belum termuat" description="Periksa koneksi lalu coba lagi." action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <div className={cn("space-y-3", current && "max-lg:hidden")}>
            {items.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-line bg-white px-4 py-5 text-[15px] text-muted">
                {tab === "kemas" ? "Belum ada pesanan untuk dikemas. Pesanan muncul di sini setelah pembayaran pembeli diverifikasi admin." :
                  tab === "preorder" ? "Tidak ada pre-order yang menunggu produksi." : tab === "kendala" ? "Tidak ada kendala yang dilaporkan." : "Belum ada kiriman di sini."}
              </p>
            ) : groups.map((g) => (
              <section key={g.label || "semua"} aria-label={g.label || undefined} className="space-y-3">
                {g.label ? <h2 className="label-mono pt-1 text-[13px] text-muted">{g.label}</h2> : null}
                {g.items.map((s) => {
                  const on = active?.id === s.id;
                  return (
                    <button key={s.id} type="button" onClick={() => go({ id: s.id })} aria-current={on ? "true" : undefined}
                      className={cn("block w-full rounded-[18px] border-2 bg-white p-4 text-left", on ? "lg:border-purple" : "border-line hover:border-ink/20", current?.id === s.id && "border-purple")}>
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[14px] font-semibold">{shipRef(s)}</span>{shipChip(s, tab)}
                      </span>
                      <span className="mt-2 hidden font-bold lg:block">{s.items.length} produk · {s.packs} pak</span>
                      <span className="mt-2 block space-y-2 lg:hidden">
                        {s.items.map((i) => (
                          <span key={i.product_id} className="flex items-center gap-3"><Thumb src={i.image} size={48} /><span className="flex-1 font-semibold">{i.product_name}</span><span className="font-mono font-semibold">×{i.qty}</span></span>
                        ))}
                      </span>
                      <span className="mt-1 block text-[14px] text-muted">→ {s.buyer_first_name} · {s.buyer_city}</span>
                    </button>
                  );
                })}
              </section>
            ))}
          </div>
          {active ? (
            <div className={cn(!current && "max-lg:hidden")}>
              <button type="button" onClick={() => go({ id: null })} className="mb-3 inline-flex items-center gap-1 font-bold text-purple lg:hidden">
                <ArrowLeft className="size-4" aria-hidden /> Semua pesanan
              </button>
              <ShipmentDetail key={active.id} s={active} tab={tab} kitchenName={kitchenName} />
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

function ShipmentDetail({ s, tab, kitchenName }: { s: SellerShipment; tab: Tab; kitchenName: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const fileId = useId();
  const tempId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [check, setCheck] = useState<PackChecklist>(s.pack_checklist ?? {});
  const [photo, setPhoto] = useState<{ id: string | null; url: string }>({ id: s.sealed_photo_upload_id, url: s.sealed_photo_url });
  const [temp, setTemp] = useState(s.pack_temp_c == null ? "" : String(s.pack_temp_c));
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issueOpen, setIssueOpen] = useState(false);
  const [issue, setIssue] = useState("");
  const [issueErr, setIssueErr] = useState("");
  const [unready, setUnready] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["seller-orders"] }); void qc.invalidateQueries({ queryKey: ["seller-home"] }); };

  const open = s.status === "menunggu_jadwal" || s.status === "dikemas";
  const ready = !!s.kitchen_ready_at;
  const issueOpenNow = !!s.kitchen_issue;
  const producing = s.production_status != null && s.production_status !== "selesai";
  const editable = open && !ready && !producing;
  const withPhoto = { ...check, foto: !!photo.id };
  const complete = CHECKS.every((c) => withPhoto[c.key]);

  const save = async (next: PackChecklist, photoId: string | null, t: string) => {
    const n = t.trim() === "" ? null : Number(t.replace(",", ".").replace("−", "-"));
    try {
      await api(`/kitchen/shipments/${s.id}/pack`, {
        method: "PUT", body: { checklist: { ...next, foto: !!photoId }, sealed_photo_upload_id: photoId, pack_temp_c: Number.isFinite(n) ? n : null },
      });
    } catch (e) {
      toast({ tone: "error", title: "Checklist belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    }
  };
  const toggle = (k: keyof PackChecklist) => {
    if (k === "foto") { fileRef.current?.click(); return; }
    const next = { ...check, [k]: !check[k] };
    setCheck(next);
    void save(next, photo.id, temp);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try {
      const up = await uploadFile(f, "sealed_photo", { base: "/kitchen" });
      setPhoto({ id: up.upload_id, url: up.previewUrl });
      await save(check, up.upload_id, temp);
    } catch (e) {
      toast({ tone: "error", title: "Foto belum terunggah", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setUploading(false);
    }
  };
  const setReady = async (v: boolean) => {
    setBusy(true);
    try {
      await api(`/kitchen/shipments/${s.id}/ready`, { method: "POST", body: { ready: v } });
      toast({ title: v ? "Ditandai siap dijemput" : "Tanda siap dibatalkan", description: v ? "Admin memesan kurir dan memberi kabar jam pasti." : undefined });
      setUnready(false);
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const production = async (status: "diproduksi" | "selesai") => {
    setBusy(true);
    try {
      await api(`/kitchen/shipments/${s.id}/production`, { method: "POST", body: { status } });
      toast({ title: status === "selesai" ? "Produksi selesai — lanjut kemas" : "Produksi dimulai" });
      refresh();
    } catch (e) {
      toast({ tone: "error", title: "Belum tersimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  const sendIssue = async () => {
    if (issue.trim().length < 5) { setIssueErr("Ceritakan kendalanya, mis. produk kurang 1 pak."); return; }
    setBusy(true);
    try {
      await api(`/kitchen/shipments/${s.id}/issue`, { method: "POST", body: { issue } });
      toast({ title: "Kendala terkirim ke admin", description: "Admin akan menghubungimu. Jangan ganti produk tanpa persetujuan admin." });
      setIssueOpen(false);
      refresh();
    } catch (e) {
      setIssueErr(e instanceof ApiError ? (e.fields.issue ?? e.message) : "Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article aria-labelledby={`ship-${s.id}`} className="rounded-[18px] border border-line bg-white p-5 sm:p-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id={`ship-${s.id}`} className="text-[20px] font-bold">{s.order_no} · Kiriman {s.seq}/{s.shipment_count}</h2>
        {shipChip(s, tab)}
        {s.paid_at ? <span className="ml-auto text-[14px] text-muted">dibayar {dayMonthTime(s.paid_at)}</span> : null}
      </header>

      <div className="mt-4 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <h3 className="label-mono text-[12px] text-muted">ISI KIRIMAN</h3>
          <ul className="mt-2 divide-y divide-line">
            {s.items.map((i) => (
              <li key={i.product_id} className="flex items-center gap-3 py-2.5">
                <Thumb src={i.image} size={52} />
                <span className="flex-1 font-semibold">{i.product_name}{i.preorder_days ? <Chip tone="purple" className="ml-2">pre-order</Chip> : null}</span>
                <span className="font-mono text-[17px] font-semibold">× {i.qty}</span>
              </li>
            ))}
          </ul>
          <dl className="divide-y divide-line border-t border-line text-[15px]">
            <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5"><dt className="text-muted">Penerima</dt><dd>{s.buyer_first_name} · {s.buyer_city} <span className="text-muted">(alamat lengkap dipegang admin & kurir)</span></dd></div>
            {s.production_status ? (
              <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5"><dt className="text-muted">Produksi</dt>
                <dd>{PROD_LABEL[s.production_status]![0]}{s.produce_by ? ` · siap paling lambat ${dayMonth(s.produce_by)}` : ""}</dd></div>
            ) : null}
            <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5"><dt className="text-muted">Jemput</dt>
              <dd>{s.pickup_at ? `${dayMonthTime(s.pickup_at)} oleh mitra logistik berpendingin` : "Jadwal jemput diatur admin"}</dd></div>
            {s.kitchen_note ? <div className="grid grid-cols-[120px_1fr] gap-3 py-2.5"><dt className="text-muted">Catatan</dt><dd>{s.kitchen_note}</dd></div> : null}
          </dl>
        </div>
        <div className="flex flex-col items-start gap-3 max-xl:hidden">
          <ShipmentLabel s={s} kitchenName={kitchenName} tilt className="w-full" />
          <Link href={`/penjual/pesanan/label?id=${s.id}&tab=${tab}`} target="_blank" className="inline-flex h-11 items-center rounded-xl border border-line px-4 font-bold">Cetak label</Link>
        </div>
      </div>

      {issueOpenNow ? (
        <InfoNote label="KENDALA" tone="yellow" className="mt-4">
          <p><b>Dilaporkan {s.kitchen_issue_at ? dayMonthTime(s.kitchen_issue_at) : ""}:</b> {s.kitchen_issue}</p>
          <p className="mt-1">Tunggu arahan admin. Kiriman kembali ke &ldquo;Perlu dikemas&rdquo; setelah admin menandai kendala selesai.</p>
        </InfoNote>
      ) : null}

      {producing && open ? (
        <div className="mt-5 rounded-xl border border-line p-4">
          <p className="font-bold">Pre-order {s.production_status === "menunggu" ? "belum diproduksi" : "sedang diproduksi"}</p>
          <p className="text-[14px] text-muted">Checklist kemas terbuka setelah produksi selesai dan produk sudah beku keras.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {s.production_status === "menunggu" ? <Button variant="outline" loading={busy} onClick={() => void production("diproduksi")}>Mulai produksi</Button> : null}
            <Button loading={busy} onClick={() => void production("selesai")}>Produksi selesai & beku</Button>
          </div>
        </div>
      ) : null}

      {open && !producing ? (
        <>
          <h3 className="label-mono mt-5 text-[12px] text-muted">CHECKLIST KEMAS</h3>
          <ul className="mt-1 divide-y divide-line">
            {CHECKS.map((c) => {
              const on = !!withPhoto[c.key];
              return (
                <li key={c.key}>
                  <button type="button" role="checkbox" aria-checked={on} disabled={!editable} onClick={() => toggle(c.key)}
                    className="flex w-full items-center gap-3 py-3 text-left text-[16px] disabled:cursor-default">
                    <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-md border-2", on ? "border-purple bg-purple text-white" : "border-ink/40 bg-white")}>
                      {on ? <Check className="size-4" strokeWidth={3} /> : null}
                    </span>
                    {c.label(s)}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <input ref={fileRef} id={fileId} type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" className="sr-only"
                disabled={!editable || uploading} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
              <label htmlFor={fileId} className={cn("flex min-h-[78px] items-center gap-4 rounded-xl border-2 border-dashed border-line bg-paper p-3", editable && "cursor-pointer hover:border-purple")}>
                {photo.url
                  // eslint-disable-next-line @next/next/no-img-element -- presigned GET singkat
                  ? <img src={photo.url} alt="Foto paket tersegel" className="size-14 rounded-lg object-cover" />
                  : <span aria-hidden className="grid size-11 place-items-center rounded-lg bg-purple-soft text-purple"><Plus className="size-5" /></span>}
                <span>
                  <span className="block font-bold">{uploading ? "Mengunggah…" : photo.url ? "Ganti foto paket" : "Foto paket tersegel"}</span>
                  <span className="text-[14px] text-muted">Wajib · terlihat label & segel</span>
                </span>
              </label>
            </div>
            <Field label="Suhu freezer saat kemas (opsional)" htmlFor={tempId}>
              <input id={tempId} inputMode="decimal" value={temp} disabled={!editable} placeholder="-20" className={cn(inputClass, "font-mono")}
                onChange={(e) => setTemp(e.target.value.replace(/[^\d,.\-−]/g, ""))} onBlur={() => void save(check, photo.id, temp)} />
            </Field>
          </div>
          <InfoNote className="mt-4">
            Setelah &ldquo;Siap dijemput&rdquo;, admin memesan kurir dan memberi kabar jam pasti. Produk kurang/habis? Tekan &ldquo;Ada kendala&rdquo;, jangan diganti produk lain tanpa persetujuan admin.
          </InfoNote>
          <div className="mt-4 flex flex-wrap justify-end gap-3 max-sm:sticky max-sm:bottom-20 max-sm:bg-white max-sm:py-2">
            {!issueOpenNow ? <Button variant="outline" className="border-danger/60 text-danger" onClick={() => { setIssue(""); setIssueErr(""); setIssueOpen(true); }}>Ada kendala</Button> : null}
            {ready
              ? <Button variant="outline" onClick={() => setUnready(true)}>Batalkan tanda siap</Button>
              : <Button loading={busy} disabled={!complete || issueOpenNow} onClick={() => void setReady(true)}>Tandai siap dijemput</Button>}
          </div>
          {!ready && !complete ? <p className="mt-2 text-right text-[13px] text-muted">Lengkapi checklist dan unggah foto paket tersegel dulu.</p> : null}
        </>
      ) : null}

      {!open ? (
        <dl className="mt-4 grid gap-2 text-[15px] sm:grid-cols-2">
          {s.packed_at ? <div><dt className="text-muted">Dikemas</dt><dd>{dayMonthTime(s.packed_at)}</dd></div> : null}
          {s.shipped_at ? <div><dt className="text-muted">Dijemput kurir</dt><dd>{dayMonthTime(s.shipped_at)}</dd></div> : null}
          {s.delivered_at ? <div><dt className="text-muted">Diterima pembeli</dt><dd>{dayMonthTime(s.delivered_at)}</dd></div> : null}
          {s.completed_at ? <div><dt className="text-muted">Selesai</dt><dd>{dayMonthTime(s.completed_at)} · {s.cost_complete === false ? "ada item tanpa harga distributor" : rupiah(s.cost_value)}</dd></div> : null}
          {s.sealed_photo_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- presigned GET singkat
            <div className="sm:col-span-2"><dt className="text-muted">Foto paket tersegel</dt><dd><img src={s.sealed_photo_url} alt="Foto paket tersegel" className="mt-1 h-32 rounded-lg object-cover" /></dd></div>
          ) : null}
        </dl>
      ) : null}

      <Dialog open={issueOpen} onClose={() => setIssueOpen(false)} title="Laporkan kendala ke admin"
        footer={<><Button variant="ghost" onClick={() => setIssueOpen(false)}>Batal</Button><Button loading={busy} onClick={() => void sendIssue()}>Kirim ke admin</Button></>}>
        <Field label="Apa kendalanya?" htmlFor={`${s.id}-issue`} error={issueErr} hint="Mis. Bakso tinggal 2 pak, pesanan 3 pak. Admin akan menghubungi pembeli.">
          <textarea id={`${s.id}-issue`} rows={4} value={issue} onChange={(e) => setIssue(e.target.value)} className={cn(inputClass, "h-auto py-2")} maxLength={500} />
        </Field>
      </Dialog>
      <ConfirmDialog open={unready} onClose={() => setUnready(false)} onConfirm={() => void setReady(false)} loading={busy} title="Batalkan tanda siap dijemput?" confirmLabel="Batalkan tanda siap">
        <p>Admin melihat kiriman ini belum siap. Kabari admin kalau kurir sudah terlanjur dipesan.</p>
      </ConfirmDialog>
    </article>
  );
}

/** Dipakai halaman cetak label. */
export function useShipmentsForLabel(tab: string) {
  const [items, setItems] = useState<SellerShipment[] | null>(null);
  useEffect(() => {
    const tabs = tab === "semua" ? ["kemas", "siap"] : [tab];
    void Promise.all(tabs.map((t) => api<{ items: SellerShipment[] }>(`/kitchen/orders?tab=${t}`))).then((r) => setItems(r.flatMap((x) => x.items)));
  }, [tab]);
  return items;
}
