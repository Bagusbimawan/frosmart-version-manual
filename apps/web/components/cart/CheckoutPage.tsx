"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Info, MapPin, Truck } from "lucide-react";
import { BottomSheet, Button, Chip, Dialog, Empty, PlaceholderChip, Skeleton, cn, rupiah, useToast } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { api, ApiError } from "@/lib/api-client";
import { reloadServerCart } from "@/lib/cart";
import type { Address, Quote, QuoteShipment } from "@/lib/types";
import { FlowStepper, KitchenIcon } from "./flow";

const isPlaceholder = (s: string) => s.startsWith("[");
/** "[NAMA BANK 1]" → "[BANK 1]" (chip ringkas di metode pembayaran). */
const bankChip = (s: string) => (isPlaceholder(s) ? s.replace("NAMA ", "") : s);

function maskPhone(p: string) {
  const l = "0" + p.replace(/^62/, "");
  return l.length >= 8 ? `${l.slice(0, 4)}-xxxx-${l.slice(-4)}` : l;
}

function AddressCard({ a, onChange, warn }: { a: Address; onChange: () => void; warn?: string }) {
  return (
    <section aria-label="Alamat pengiriman" className="rounded-2xl border border-line bg-white p-4 sm:px-6 sm:py-5">
      <div className="flex gap-3">
        <MapPin size={20} aria-hidden className="mt-0.5 shrink-0 text-purple" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] sm:text-[16px]">
            <b>{a.label} · {a.recipient}</b>
            <span className="hidden text-muted sm:inline"> · {maskPhone(a.phone)}</span>
          </p>
          <p className="mt-0.5 text-[15px] leading-relaxed text-ink/80">{a.address}, {a.city} {a.postal_code}</p>
        </div>
        <button type="button" onClick={onChange} className="self-start text-[15px] font-bold text-purple hover:underline">Ganti</button>
      </div>
      {warn ? <p role="alert" className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn">{warn}</p> : null}
    </section>
  );
}

function ShipmentCard({ sh }: { sh: QuoteShipment }) {
  const k = sh.kitchen;
  const when = sh.ship_day_label ? `Estimasi dikirim ${sh.ship_day_label}.` : "Jadwal kirim dikabari admin.";
  return (
    <section aria-label={`Kiriman ${sh.seq} dari ${k.name}`} className="overflow-hidden rounded-2xl border border-line bg-white">
      <header className="flex items-center gap-2.5 px-4 pt-4 sm:border-b sm:border-line sm:px-6 sm:py-4">
        <span className="hidden sm:inline-flex"><KitchenIcon /></span>
        <h2 className="font-bold sm:text-[16px]">{k.name}</h2>
        <span className="hidden text-[13px] text-muted sm:inline">· {k.city}</span>
      </header>
      <ul className="space-y-3 px-4 pt-3 sm:px-6 sm:pt-4">
        {k.items.map((it) => (
          <li key={it.product_id} className="flex items-center gap-3 sm:gap-4">
            <span className="relative size-[52px] shrink-0 overflow-hidden rounded-[10px] bg-line sm:size-16">
              {it.image ? <Image src={it.image} alt="" fill sizes="64px" className="object-cover" /> : null}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug sm:text-[16px]">{it.name}</p>
              <p className="text-[13px] text-muted">{it.qty} pak<span className="hidden sm:inline">{it.storage_temp ? ` · simpan ${it.storage_temp}` : ""}</span></p>
              {it.preorder ? <p className="text-[13px] font-semibold text-purple">Pre-order · siap dikirim ±{it.preorder_days} hari setelah bayar</p> : null}
            </div>
            <span className="font-bold sm:text-[16px]">{rupiah(it.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="m-4 flex items-start gap-3 rounded-xl bg-purple-soft px-4 py-3 sm:mx-6 sm:mb-4 sm:mt-4">
        <Truck size={18} aria-hidden className="mt-0.5 hidden shrink-0 text-purple sm:block" />
        <div className="min-w-0 flex-1 text-purple-dark">
          <p className="text-[14px] font-bold">Pengiriman berpendingin<span className="hidden sm:inline"> · dijadwalkan admin</span></p>
          <p className="text-[13px] text-purple">
            <span className="sm:hidden">{sh.seq === 1 ? `Dijadwalkan admin · estimasi ${sh.ship_day_label || "dikabari admin"}` : "Dikirim terpisah"}</span>
            <span className="hidden sm:inline">{sh.seq === 1 ? `${when} Resi dikabari setelah pembayaran terverifikasi.` : `Dikirim terpisah dari dapur ini. ${when}`}</span>
          </p>
        </div>
        <span className="text-[14px] font-bold text-purple-dark">{rupiah(sh.fee)}</span>
      </div>
    </section>
  );
}

function PaymentMethod({ banks }: { banks: string[] }) {
  return (
    <section aria-labelledby="metode-h" className="rounded-2xl border border-line bg-white p-4 sm:px-6 sm:py-5">
      <h2 id="metode-h" className="font-bold sm:text-[17px]">Metode pembayaran</h2>
      <div role="radiogroup" aria-labelledby="metode-h" className="mt-3">
        <div role="radio" aria-checked="true" tabIndex={0} className="flex gap-3.5 rounded-2xl border-2 border-purple bg-[#fbfaff] p-4 sm:px-5">
          <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-purple"><span className="size-2.5 rounded-full bg-purple" /></span>
          <div>
            <p className="font-bold sm:text-[16px]">Transfer bank</p>
            <p className="mt-1 text-sm leading-relaxed text-muted sm:text-[15px]">
              <span className="sm:hidden">Transfer, unggah bukti, lalu diverifikasi tim Frosmart.</span>
              <span className="hidden sm:inline">Transfer ke rekening Frosmart, lalu unggah bukti. Tim kami memverifikasi manual, biasanya kurang dari 1 jam di jam kerja.</span>
            </p>
            {banks.length ? (
              <div className="mt-3 hidden flex-wrap gap-2 sm:flex">
                {banks.map((b, i) => (isPlaceholder(b) ? <PlaceholderChip key={i} className="px-2.5 py-1">{bankChip(b)}</PlaceholderChip> : <Chip key={i}>{b}</Chip>))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <p className="mt-3 flex items-center gap-2 text-[13px] text-muted"><Info size={15} aria-hidden className="hidden sm:block" />Metode lain (VA, QRIS, kartu) menyusul.</p>
    </section>
  );
}

function AddressPicker({ open, onClose, addresses, value, onPick }: { open: boolean; onClose: () => void; addresses: Address[]; value: string; onPick: (id: string) => void }) {
  const name = useId();
  const list = (
    <fieldset>
      <legend className="sr-only">Pilih alamat</legend>
      <ul className="space-y-2.5">
        {addresses.map((a) => {
          const out = !a.in_service_area || !a.city_active;
          return (
            <li key={a.id}>
              <label className={cn("flex cursor-pointer gap-3 rounded-xl border p-3.5", a.id === value ? "border-2 border-purple bg-[#fbfaff]" : "border-line")}>
                <input type="radio" name={name} checked={a.id === value} onChange={() => onPick(a.id)} className="mt-1 accent-purple" />
                <span className="min-w-0 text-[15px]">
                  <b>{a.label} · {a.recipient}</b>{out ? <Chip tone="warn" className="ml-2 px-2 py-0.5">Belum terjangkau</Chip> : null}
                  <span className="block text-muted">{a.address}, {a.city} {a.postal_code}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <Link href="/akun/alamat?next=/checkout" className="mt-3 inline-block text-sm font-bold text-purple hover:underline">+ Tambah alamat baru</Link>
    </fieldset>
  );
  return (
    <>
      <div className="hidden sm:block"><Dialog open={open} onClose={onClose} title="Kirim ke alamat">{list}</Dialog></div>
      <div className="sm:hidden"><BottomSheet open={open} onClose={onClose} title="Kirim ke alamat">{list}</BottomSheet></div>
    </>
  );
}

function SummarySkeleton() {
  return <div className="space-y-4" aria-busy="true" aria-label="Menghitung ongkir">{[0, 1].map((i) => <div key={i} className="rounded-2xl border border-line bg-white p-5"><Skeleton className="h-5 w-40" /><Skeleton className="mt-4 h-16 w-full" /></div>)}</div>;
}

/** Checkout.jpg / Checkout-M.jpg */
/** Kunci idempoten checkout. crypto.randomUUID hanya ada di konteks aman (https) & browser baru; cadangan pakai getRandomValues. */
function newRequestKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function CheckoutPage({ addresses }: { addresses: Address[] }) {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const initial = addresses.find((a) => a.is_default) ?? addresses[0];
  const [addressId, setAddressId] = useState(initial?.id ?? "");
  const [picker, setPicker] = useState(false);
  const [creating, setCreating] = useState(false);
  // Satu kunci per percobaan checkout: klik ganda / request yang diulang mengembalikan pesanan yang sama.
  const requestKey = useRef<string>(newRequestKey());
  const [queued, setQueued] = useState(false);
  const address = addresses.find((a) => a.id === addressId);

  const quote = useQuery({
    queryKey: ["quote", addressId],
    queryFn: () => api<Quote>("/checkout/quote", { method: "POST", body: { address_id: addressId } }),
    enabled: !!addressId,
    retry: false,
    staleTime: 0,
  });
  const err = quote.error instanceof ApiError ? quote.error : null;
  const q = quote.data;

  const create = async () => {
    if (!q) return;
    setCreating(true);
    try {
      // Saat ramai (war), server menjawab checkout_busy: coba lagi otomatis dengan kunci yang sama
      // (aman: tidak mungkin jadi dua pesanan), jeda 1,5–3 dtk, maksimal ±30 dtk.
      let r: { order_no: string } | undefined;
      for (let attempt = 0; ; attempt++) {
        try {
          r = await api<{ order_no: string }>("/orders", { method: "POST", body: { address_id: addressId, expected_total: q.total }, headers: { "Idempotency-Key": requestKey.current } });
          break;
        } catch (e) {
          if (!(e instanceof ApiError && e.code === "checkout_busy") || attempt >= 12) throw e;
          setQueued(true);
          await new Promise((res) => setTimeout(res, 1500 + Math.random() * 1500));
        }
      }
      setQueued(false);
      await reloadServerCart().catch(() => undefined);
      router.push(`/bayar/${r.order_no}`);
    } catch (e) {
      setCreating(false);
      setQueued(false);
      if (e instanceof ApiError && (e.code === "stock_changed" || e.code === "sold_out")) {
        toast({ tone: "error", title: e.code === "sold_out" ? "Stok habis" : "Stok berubah", description: e.message, action: { label: "Buka keranjang", onClick: () => router.push("/keranjang") } });
        await reloadServerCart().catch(() => undefined);
      } else if (e instanceof ApiError && e.code === "price_changed") {
        toast({ tone: "error", title: "Ringkasan diperbarui", description: e.message });
      } else {
        toast({ tone: "error", title: "Pesanan belum dibuat", description: e instanceof ApiError ? e.message : "Periksa koneksi lalu coba lagi." });
      }
      void qc.invalidateQueries({ queryKey: ["quote"] });
    }
  };

  const blocked = !q || creating;
  const outOfArea = err?.code === "out_of_area" || err?.code === "no_rate" ? err.message : undefined;

  if (!addresses.length) {
    return (
      <>
        <MobileBackHeader title="Checkout" backHref="/keranjang" right={<span className="num px-3 text-sm text-muted">2/4</span>} />
        <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 sm:py-8 min-[1328px]:px-0">
          <FlowStepper current={2} />
          <Empty className="mt-6 rounded-2xl border border-line bg-white" label="ALAMAT" title="Tambahkan alamat pengiriman dulu"
            description="Kami perlu alamat untuk menghitung ongkir berpendingin per dapur."
            action={<Link href="/akun/alamat?next=/checkout" className="inline-flex h-11 items-center rounded-[11px] bg-purple px-5 font-bold text-white">Tambah alamat</Link>} />
        </div>
      </>
    );
  }

  return (
    <>
      <MobileBackHeader title="Checkout" backHref="/keranjang" right={<span className="num px-3 text-sm text-muted">2/4</span>} />
      <div className="mx-auto max-w-[1280px] px-4 pb-36 pt-4 sm:px-6 sm:pb-16 sm:pt-8 min-[1328px]:px-0">
        <FlowStepper current={2} />
        <div className="grid grid-cols-1 gap-7 sm:mt-7 lg:grid-cols-[1fr_386px]">
          <div className="min-w-0 space-y-4 sm:space-y-5">
            <h1 className="font-heading hidden text-[40px] leading-none sm:block">Checkout</h1>
            <h1 className="sr-only sm:hidden">Checkout</h1>
            {address ? <AddressCard a={address} onChange={() => setPicker(true)} warn={outOfArea} /> : null}

            {err && !outOfArea ? (
              err.code === "cart_empty" ? (
                <Empty className="rounded-2xl border border-line bg-white" title="Belum ada barang yang dipilih"
                  description="Centang barang di keranjang yang ingin dibayar sekarang."
                  action={<Link href="/keranjang" className="inline-flex h-11 items-center rounded-[11px] bg-purple px-5 font-bold text-white">Buka keranjang</Link>} />
              ) : (
                <div role="alert" className="rounded-2xl border border-line bg-white p-5">
                  <p className="font-bold">Ringkasan belum bisa dihitung</p>
                  <p className="text-sm text-muted">{err.message}</p>
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => quote.refetch()}>Coba lagi</Button>
                </div>
              )
            ) : quote.isLoading ? (
              <SummarySkeleton />
            ) : q ? (
              <>
                {q.shipments.map((sh) => <ShipmentCard key={sh.seq} sh={sh} />)}
                <PaymentMethod banks={q.banks} />
                {/* Rincian (mobile) */}
                <dl className="space-y-2 rounded-2xl border border-line bg-white p-4 text-[15px] lg:hidden">
                  <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{rupiah(q.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">Ongkir ({q.shipments.length} kiriman)</dt><dd>{rupiah(q.shipping_total)}</dd></div>
                  {q.unique_code_enabled ? <div className="flex justify-between"><dt className="text-muted">Kode unik</dt><dd className="text-muted">di langkah berikut</dd></div> : null}
                </dl>
              </>
            ) : null}
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-24 rounded-[18px] border border-line bg-white p-6 shadow-[0_10px_30px_-18px_rgb(28_26_39/0.25)]">
              <h2 className="text-[17px] font-bold">Ringkasan</h2>
              <dl className="mt-3 space-y-2.5 border-b border-line pb-4 text-[15px]">
                <div className="flex justify-between"><dt className="text-muted">Subtotal ({q?.item_count ?? 0} barang)</dt><dd>{q ? rupiah(q.subtotal) : "—"}</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Ongkir berpendingin ({q?.shipments.length ?? 0} kiriman)</dt><dd>{q ? rupiah(q.shipping_total) : "—"}</dd></div>
                {q?.unique_code_enabled !== false ? <div className="flex justify-between"><dt className="text-muted">Kode unik</dt><dd className="text-muted">dibuat di langkah berikut</dd></div> : null}
              </dl>
              <div className="flex items-baseline justify-between py-4">
                <span className="font-bold">Total</span>
                <span className="font-heading text-[30px]">{q ? rupiah(q.total) : "—"}</span>
              </div>
              <Button block size="lg" className="h-[52px] rounded-xl" disabled={blocked} loading={creating} onClick={create}>
                Buat pesanan &amp; lihat cara transfer <ArrowRight size={18} aria-hidden />
              </Button>
              {queued ? <p role="status" className="mt-3 text-center text-[14px] font-semibold text-warn">Lagi ramai, pesananmu sedang diantrekan. Jangan tutup halaman ini.</p> : null}
              <p className="mt-3 text-center text-[13px] text-muted">Stok ditahan {q?.deadline_hours ?? 24} jam sampai pembayaran diverifikasi.</p>
            </div>
          </aside>
        </div>
      </div>

      {/* Bar bawah (mobile & tablet) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-3">
          <div>
            {queued ? <p role="status" className="text-[13px] font-semibold text-warn">Lagi ramai, sedang diantrekan…</p> : <p className="text-[13px] text-muted">Total</p>}
            <p className="text-[22px] font-extrabold leading-tight">{q ? rupiah(q.total) : "—"}</p>
          </div>
          <Button size="lg" className="h-12 rounded-xl px-5" disabled={blocked} loading={creating} onClick={create}>Buat pesanan</Button>
        </div>
      </div>

      <AddressPicker open={picker} onClose={() => setPicker(false)} addresses={addresses} value={addressId}
        onPick={(id) => { setAddressId(id); setPicker(false); }} />
    </>
  );
}
