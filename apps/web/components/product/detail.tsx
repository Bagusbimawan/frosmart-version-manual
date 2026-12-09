"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Minus, Plus, Snowflake } from "lucide-react";
import { BottomSheet, Button, cn, rupiah } from "@frosmart/ui";
import { flushCart } from "@/lib/cart";
import type { ProductDetail, ShippingRate } from "@/lib/types";
import { ProductBadge, useAddToCart } from "./ProductCard";

/* ---------- Galeri ---------- */
export function Gallery({ p }: { p: ProductDetail }) {
  const [i, setI] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const imgs = p.images.length ? p.images : [""];
  const onScroll = () => {
    const el = scroller.current;
    if (el) setI(Math.round(el.scrollLeft / el.clientWidth));
  };
  return (
    <div>
      {/* Mobile: carousel geser + titik */}
      <div className="relative sm:hidden">
        <div ref={scroller} onScroll={onScroll} className="flex aspect-[402/400] snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]">
          {imgs.map((src, n) => (
            <div key={n} className="relative w-full shrink-0 snap-center bg-line">
              {src ? <Image src={src} alt={n === 0 ? p.name : `${p.name}, foto ${n + 1}`} fill priority={n === 0} sizes="100vw" className="object-cover" /> : null}
            </div>
          ))}
        </div>
        <ProductBadge badge={p.badge} stock={p.stock} days={p.preorder?.days} className="absolute left-3.5 top-3.5" />
        {imgs.length > 1 ? (
          <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5" aria-hidden>
            {imgs.map((_, n) => <span key={n} className={cn("h-1.5 rounded-full bg-white transition-all", n === i ? "w-5" : "w-1.5 opacity-70")} />)}
          </div>
        ) : null}
      </div>
      {/* Desktop: foto besar + thumbnail */}
      <div className="hidden sm:block">
        <div className="relative aspect-square overflow-hidden rounded-[18px] bg-line">
          {imgs[i] ? <Image src={imgs[i]!} alt={i === 0 ? p.name : `${p.name}, foto ${i + 1}`} fill priority sizes="650px" className="object-cover" /> : null}
          <ProductBadge badge={p.badge} stock={p.stock} days={p.preorder?.days} className="absolute left-4 top-4 px-3 py-1.5 text-sm" />
          {imgs.length > 1 ? (
            <span className="num absolute bottom-4 right-4 rounded-lg bg-ink/75 px-2.5 py-1 text-sm text-white">{i + 1} / {imgs.length}</span>
          ) : null}
        </div>
        {imgs.length > 1 ? (
          <div className="mt-3 flex gap-3" role="tablist" aria-label="Foto produk">
            {imgs.map((src, n) => (
              <button key={n} type="button" role="tab" aria-selected={n === i} aria-label={`Foto ${n + 1}`} onClick={() => setI(n)}
                className={cn("relative size-[74px] overflow-hidden rounded-xl border-2", n === i ? "border-purple" : "border-transparent")}>
                {src ? <Image src={src} alt="" fill sizes="74px" className="object-cover" /> : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------- Jumlah ---------- */
export function QtyStepper({ value, onChange, max, min = 1, compact }: { value: number; onChange: (n: number) => void; max: number; min?: number; compact?: boolean }) {
  const id = useId();
  return (
    <div className={cn("inline-flex items-center rounded-xl border border-line bg-white", compact ? "h-12" : "h-[46px]")}>
      <button type="button" aria-label="Kurangi" disabled={value <= min} onClick={() => onChange(value - 1)} className="grid h-full w-11 place-items-center disabled:text-line">
        <Minus size={16} aria-hidden />
      </button>
      <label htmlFor={id} className="sr-only">Jumlah</label>
      <input id={id} inputMode="numeric" value={value}
        onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, "")); if (n) onChange(Math.min(n, max)); }}
        className="w-9 text-center text-[17px] font-bold focus:outline-none" />
      <button type="button" aria-label="Tambah" disabled={value >= max} onClick={() => onChange(value + 1)} className="grid h-full w-11 place-items-center disabled:text-line">
        <Plus size={16} aria-hidden />
      </button>
    </div>
  );
}

function limitOf(p: ProductDetail) {
  if (p.kitchen_off) return 0;
  if (p.stock <= 0 && p.preorder) return p.preorder.max_per_order;
  return Math.max(0, Math.min(p.max_per_order, p.stock));
}

const minOf = (p: ProductDetail) => Math.max(1, p.min_order || 1);
// Keranjang tamu membatasi qty dengan "stock": untuk pre-order pakai maks. per pesanan pre-order.
const cardOf = (p: ProductDetail) => ({ ...p, stock: limitOf(p), max_per_order: limitOf(p), image: p.images[0] ?? "", kitchen_slug: p.kitchen.slug, kitchen_name: p.kitchen.name });

function offText(p: ProductDetail) {
  const until = p.kitchen_off?.until ? new Date(p.kitchen_off.until).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" }) : "";
  return until ? `Dapur libur sampai ${until}` : "Dapur sedang tidak menerima pesanan";
}

/** Info pre-order / dapur libur di atas kotak beli. */
export function AvailabilityNote({ p }: { p: ProductDetail }) {
  if (p.kitchen_off) return <p className="rounded-xl bg-[#efedf3] px-4 py-3 text-sm"><b>{offText(p)}.</b> Produk belum bisa dibeli. Cek lagi nanti atau tanya admin lewat WhatsApp.</p>;
  if (p.stock <= 0 && p.preorder) {
    return (
      <p className="rounded-xl bg-purple-soft px-4 py-3 text-sm text-purple-dark">
        <b>Stok habis · Pre-order, siap dikirim ±{p.preorder.days} hari setelah bayar.</b> Bayar penuh di awal; dapur memasak setelah pembayaran diverifikasi admin.
      </p>
    );
  }
  return null;
}

/* ---------- Kotak beli (desktop) ---------- */
export function BuyBox({ p }: { p: ProductDetail }) {
  const [qty, setQty] = useState(() => minOf(p));
  const add = useAddToCart();
  const router = useRouter();
  const max = limitOf(p);
  const card = cardOf(p);
  if (max === 0 || max < minOf(p)) {
    if (p.kitchen_off) return <AvailabilityNote p={p} />;
    return <p className="rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn"><b>Stok habis.</b> Gunakan “Ingatkan saat ada” di halaman Belanja, atau tanya admin lewat WhatsApp.</p>;
  }
  const pre = p.stock <= 0 && !!p.preorder;
  return (
    <div className="space-y-4">
      <AvailabilityNote p={p} />
      <div className="flex flex-wrap items-center gap-4">
        <span className="font-bold">Jumlah</span>
        <QtyStepper value={qty} onChange={(n) => setQty(Math.max(minOf(p), n))} max={max} min={minOf(p)} />
        <span className="text-sm text-muted">
          {pre ? `Pre-order · maks ${max} per pesanan` : `Stok ${p.stock} · maks ${p.max_per_order} per pesanan`}{minOf(p) > 1 ? ` · min. ${minOf(p)}` : ""}
        </span>
      </div>
      <div className="grid grid-cols-[1fr_0.95fr] gap-3">
        <Button variant="soft" size="lg" className="h-[54px] rounded-xl" onClick={() => add(card, qty)}>+ Keranjang</Button>
        {/* Beli sekarang: tambah ke keranjang lalu langsung ke checkout. */}
        <Button size="lg" className="h-[54px] rounded-xl" onClick={async () => { add(card, qty); await flushCart().catch(() => undefined); router.push("/checkout"); }}>Beli sekarang</Button>
      </div>
    </div>
  );
}

/* ---------- Bar beli menempel (mobile) ---------- */
export function StickyBuyBar({ p }: { p: ProductDetail }) {
  const [qty, setQty] = useState(() => minOf(p));
  const add = useAddToCart();
  const max = limitOf(p) < minOf(p) ? 0 : limitOf(p);
  const card = cardOf(p);
  return (
    <>
      <div className="h-20 sm:hidden" aria-hidden />
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:hidden">
        {max === 0 ? (
          <Button block size="lg" disabled>{p.kitchen_off ? offText(p) : "Stok habis"}</Button>
        ) : (
          <>
            <QtyStepper value={qty} onChange={(n) => setQty(Math.max(minOf(p), n))} max={max} min={minOf(p)} compact />
            <Button size="lg" className="h-12 flex-1 rounded-xl" onClick={() => add(card, qty)}>{p.stock <= 0 && p.preorder ? "+ Pre-order" : "+ Keranjang"} · {rupiah(p.price * qty)}</Button>
          </>
        )}
      </div>
    </>
  );
}

/* ---------- Estimasi ongkir ---------- */
const CITY_KEY = "frosmart-city";

function useCity(rates: ShippingRate[]) {
  const [cityId, setCityId] = useState<number | null>(null);
  useEffect(() => {
    const saved = Number(localStorage.getItem(CITY_KEY));
    const pick = rates.find((r) => r.dest_city_id === saved) ?? rates.find((r) => r.dest_city === "Jakarta Selatan") ?? rates[0];
    if (pick) setCityId(pick.dest_city_id);
  }, [rates]);
  const set = (id: number) => { setCityId(id); localStorage.setItem(CITY_KEY, String(id)); };
  return [rates.find((r) => r.dest_city_id === cityId), set] as const;
}

function etaText(p: ProductDetail) {
  return `Tiba di hari jemput (dijemput ${p.kitchen.pickup.time}) setelah pembayaran terverifikasi.`;
}

export function ShippingEstimate({ p }: { p: ProductDetail }) {
  const [rate, setCity] = useCity(p.shipping_rates);
  const [sheet, setSheet] = useState(false);
  const id = useId();
  const origin = p.kitchen.city;
  return (
    <>
      {/* Desktop */}
      <section aria-labelledby={`${id}-h`} className="hidden rounded-2xl bg-ice p-5 text-ice-ink sm:block">
        <h2 id={`${id}-h`} className="flex items-center gap-2 text-[17px] font-bold"><Snowflake size={20} aria-hidden />Pengiriman berpendingin</h2>
        <div className="mt-3 flex items-center gap-3">
          <label htmlFor={id} className="text-sm">Kirim ke</label>
          <select id={id} value={rate?.dest_city_id ?? ""} onChange={(e) => setCity(Number(e.target.value))}
            className="h-10 flex-1 rounded-[10px] border border-line bg-white px-3 text-[15px] text-ink focus:border-purple focus:outline-none">
            {p.shipping_rates.map((r) => <option key={r.dest_city_id} value={r.dest_city_id}>{r.dest_city}</option>)}
          </select>
        </div>
        <p className="mt-3 text-sm leading-relaxed">
          {rate ? <>Estimasi ongkir <b>{rupiah(rate.price)}</b> dari {origin} untuk berat kirim sampai 3 kg. </> : null}
          {etaText(p)} Ongkir pasti muncul di checkout.
        </p>
      </section>
      {/* Mobile */}
      <section className="rounded-2xl bg-ice p-4 text-ice-ink sm:hidden">
        <h2 className="flex items-center gap-2 text-[15px] font-bold"><Snowflake size={18} aria-hidden />Pengiriman berpendingin</h2>
        <p className="mt-1.5 text-sm leading-relaxed">
          Ke <b>{rate?.dest_city ?? "—"}</b>{rate ? <> · estimasi ongkir {rupiah(rate.price)}</> : null} · tiba di hari jemput setelah pembayaran terverifikasi.{" "}
          <button type="button" onClick={() => setSheet(true)} className="font-bold text-purple">Ubah</button>
        </p>
      </section>
      <BottomSheet open={sheet} onClose={() => setSheet(false)} title="Kirim ke kota">
        <ul className="divide-y divide-line">
          {p.shipping_rates.map((r) => (
            <li key={r.dest_city_id}>
              <button type="button" onClick={() => { setCity(r.dest_city_id); setSheet(false); }}
                className={cn("flex w-full items-center justify-between py-3 text-left", r.dest_city_id === rate?.dest_city_id && "font-bold text-purple")}>
                {r.dest_city}<span className="text-sm text-muted">{rupiah(r.price)}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">Kota yang tidak ada di daftar ini belum terjangkau pengiriman berpendingin.</p>
      </BottomSheet>
    </>
  );
}
