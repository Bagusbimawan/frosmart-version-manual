"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Minus, Plus, Snowflake } from "lucide-react";
import { Button, Empty, Skeleton, cn, rupiah, useToast } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { api, ApiError } from "@/lib/api-client";
import { flushCart, toApiLines, useCart, type CartLine } from "@/lib/cart";
import type { CartItem, CartKitchen, CartView } from "@/lib/types";
import { CheckBox, FlowStepper, KitchenIcon } from "./flow";

function useHydrated() {
  const [h, setH] = useState(false);
  useEffect(() => setH(true), []);
  return h;
}

/** Data terkini (harga/stok) untuk isi keranjang di browser. */
export function useCartView() {
  const lines = useCart((s) => s.lines);
  const hydrated = useHydrated();
  const q = useQuery({
    queryKey: ["cart-resolve", lines.map((l) => `${l.productId}:${l.qty}:${l.selected ? 1 : 0}`).join(",")],
    queryFn: () => api<CartView>("/cart/resolve", { method: "POST", body: { items: toApiLines(lines) } }),
    enabled: hydrated && lines.length > 0,
    placeholderData: keepPreviousData,
  });
  // Qty yang melebihi stok diturunkan server → samakan di browser.
  useEffect(() => {
    if (!q.data) return;
    const st = useCart.getState();
    for (const k of q.data.kitchens) for (const it of k.items) if (it.adjusted) st.setQty(it.product_id, it.qty);
  }, [q.data]);
  return { lines, hydrated, view: lines.length ? q.data : undefined, loading: !hydrated || (lines.length > 0 && !q.data), error: q.error, refetch: q.refetch };
}

function CartQty({ item, small }: { item: CartItem; small?: boolean }) {
  const setQty = useCart((s) => s.setQty);
  const max = item.max_qty || Math.min(item.stock, item.max_per_order);
  const min = Math.max(1, item.min_order || 1);
  return (
    <div className={cn("inline-flex items-center rounded-[11px] border border-line bg-white", small ? "h-9" : "h-[38px]")}>
      <button type="button" aria-label={`Kurangi ${item.name}`} disabled={item.qty <= min} onClick={() => setQty(item.product_id, item.qty - 1)}
        className="grid h-full w-9 place-items-center disabled:text-line"><Minus size={15} strokeWidth={2.6} aria-hidden /></button>
      <span className="w-7 text-center text-[16px] font-bold" aria-live="polite" aria-label={`Jumlah ${item.qty}`}>{item.qty}</span>
      <button type="button" aria-label={`Tambah ${item.name}`} disabled={item.qty >= max} onClick={() => setQty(item.product_id, item.qty + 1)}
        className="grid h-full w-9 place-items-center disabled:text-line"><Plus size={15} strokeWidth={2.6} aria-hidden /></button>
    </div>
  );
}

function RemindLink({ name, className }: { name: string; className?: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  return (
    <button type="button" disabled={done} className={cn("text-sm font-bold text-purple/70 hover:text-purple disabled:text-muted", className)}
      onClick={async () => {
        try {
          await api("/product-requests", { method: "POST", body: { keyword: `Stok habis: ${name}` } });
          setDone(true);
          toast({ title: "Kami ingatkan saat stok ada", description: "Kabar dikirim admin lewat WhatsApp." });
        } catch (e) {
          toast({ tone: "error", title: "Gagal menyimpan", description: e instanceof ApiError ? e.message : "Coba lagi." });
        }
      }}>
      {done ? "Akan diingatkan" : "Ingatkan saat ada"}
    </button>
  );
}

function meta(it: CartItem) {
  return [it.net_weight, it.storage_temp ? `simpan ${it.storage_temp}` : ""].filter(Boolean).join(" · ");
}

function useRemove() {
  const remove = useCart((s) => s.remove);
  const toast = useToast();
  return (ids: string[]) => {
    const before = useCart.getState().lines;
    const removed = before.filter((l) => ids.includes(l.productId));
    remove(ids);
    toast({
      title: removed.length === 1 ? `${removed[0]!.name} dihapus` : `${removed.length} barang dihapus`,
      action: {
        label: "Urungkan",
        onClick: () => {
          // Kembalikan urutan semula.
          const cur = useCart.getState().lines;
          useCart.setState({ lines: before.filter((l) => cur.some((c) => c.productId === l.productId) || ids.includes(l.productId)).map((l) => cur.find((c) => c.productId === l.productId) ?? l) });
          void flushCart().catch(() => undefined);
        },
      },
    });
  };
}

function ItemRow({ it, editing }: { it: CartItem; editing: boolean }) {
  const setSelected = useCart((s) => s.setSelected);
  const remove = useRemove();
  const off = !it.available;
  const closed = it.closed_until ? new Date(it.closed_until).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" }) : "";
  const unavailableText = it.reason === "habis" ? "Stok habis · tidak ikut checkout"
    : it.reason === "libur" ? `${closed ? `Dapur libur sampai ${closed}` : "Dapur sedang tidak menerima pesanan"} · tidak ikut checkout`
    : it.reason === "kuota" ? "Kuota pre-order minggu ini penuh · tidak ikut checkout" : "Tidak tersedia · tidak ikut checkout";
  return (
    <li className="flex items-center gap-3 px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-4">
      <CheckBox checked={it.selected} disabled={off && !editing} label={`Pilih ${it.name}`}
        onChange={(v) => setSelected([it.product_id], v)} />
      <Link href={`/p/${it.slug}`} tabIndex={-1} aria-hidden className="relative size-[68px] shrink-0 overflow-hidden rounded-xl bg-line sm:size-[76px]">
        {it.image ? <Image src={it.image} alt="" fill sizes="76px" className={cn("object-cover", off && "grayscale opacity-80")} /> : null}
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={`/p/${it.slug}`} className={cn("block font-bold leading-snug hover:underline sm:text-[16px]", off && "text-muted")}>{it.name}</Link>
        {off ? (
          <p className="text-sm text-muted">{unavailableText}</p>
        ) : it.preorder ? (
          <p className="text-[13px] font-semibold text-purple">Pre-order · siap dikirim ±{it.preorder_days} hari setelah bayar</p>
        ) : it.low_stock ? (
          <p className="text-[13px] font-semibold text-warn">Sisa {it.stock} · segera checkout</p>
        ) : (
          <p className="text-[13px] text-muted">
            {meta(it)}<span className="hidden sm:inline"> · stok {it.stock}</span>
          </p>
        )}
        {off ? (
          <RemindLink name={it.name} className="mt-0.5 sm:hidden" />
        ) : (
          <>
            <button type="button" onClick={() => remove([it.product_id])} className="hidden text-[13px] font-bold text-purple hover:underline sm:block">Hapus</button>
            <div className="mt-1.5 flex items-center justify-between gap-2 sm:hidden">
              <span className="font-bold">{rupiah(it.line_total)}</span>
              <CartQty item={it} small />
            </div>
          </>
        )}
      </div>
      {off ? (
        <RemindLink name={it.name} className="hidden sm:block" />
      ) : (
        <>
          <div className="hidden sm:block"><CartQty item={it} /></div>
          <span className="hidden w-[104px] text-right text-[17px] font-bold sm:block">{rupiah(it.line_total)}</span>
        </>
      )}
    </li>
  );
}

function KitchenGroup({ k, editing }: { k: CartKitchen; editing: boolean }) {
  const setSelected = useCart((s) => s.setSelected);
  const avail = k.items.filter((i) => i.available || editing);
  const all = avail.length > 0 && avail.every((i) => i.selected);
  return (
    <section aria-label={`Dapur ${k.name}`} className="overflow-hidden rounded-2xl border border-line bg-white">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-5 sm:py-3.5">
        <CheckBox checked={all} disabled={avail.length === 0} label={`Pilih semua dari ${k.name}`}
          onChange={(v) => setSelected(avail.map((i) => i.product_id), v)} />
        <span className="hidden sm:inline-flex"><KitchenIcon /></span>
        <Link href={`/dapur/${k.slug}`} className="font-bold hover:underline sm:text-[16px]">{k.name}</Link>
        <span className="truncate text-[13px] text-muted">· {k.city}<span className="hidden sm:inline">{k.pickup_days ? ` · jemput ${k.pickup_days}` : ""}</span></span>
      </header>
      <ul className="divide-y divide-line">
        {k.items.map((it) => <ItemRow key={it.product_id} it={it} editing={editing} />)}
      </ul>
    </section>
  );
}

function CartSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Memuat keranjang">
      {[0, 1].map((i) => (
        <div key={i} className="rounded-2xl border border-line bg-white p-5">
          <Skeleton className="h-5 w-48" />
          <div className="mt-4 flex gap-4"><Skeleton className="size-[76px] rounded-xl" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div></div>
        </div>
      ))}
    </div>
  );
}

/** Keranjang.jpg / Keranjang-M.jpg */
export function CartPage() {
  const router = useRouter();
  const toast = useToast();
  const { lines, view, loading, error, refetch } = useCartView();
  const setSelected = useCart((s) => s.setSelected);
  const remove = useRemove();
  const [editing, setEditing] = useState(false);
  const [going, setGoing] = useState(false);

  const all = view?.kitchens.flatMap((k) => k.items) ?? [];
  const available = all.filter((i) => i.available);
  const allSelected = available.length > 0 && available.every((i) => i.selected);
  const selectedIds = all.filter((i) => i.selected).map((i) => i.product_id);
  const count = view?.selected_qty ?? 0;
  // Judul menghitung barang yang masih bisa dibeli (stok habis tidak ikut).
  const availQty = available.reduce((n, i) => n + i.qty, 0);
  const availKitchens = view?.kitchens.filter((k) => k.items.some((i) => i.available)).length ?? 0;

  const checkout = async () => {
    setGoing(true);
    try {
      await flushCart();
      router.push("/checkout");
    } catch {
      setGoing(false);
      toast({ tone: "error", title: "Keranjang belum tersimpan", description: "Periksa koneksi lalu coba lagi." });
    }
  };

  const empty = !loading && lines.length === 0;

  return (
    <>
      <MobileBackHeader title={<>Keranjang{view ? ` · ${availQty}` : ""}</>} backHref="/"
        right={lines.length ? (
          <button type="button" onClick={() => setEditing(!editing)} className="px-3 text-[15px] font-bold text-purple" aria-pressed={editing}>
            {editing ? "Selesai" : "Ubah"}
          </button>
        ) : null} />
      <div className="mx-auto max-w-[1280px] px-4 pb-40 pt-4 sm:px-6 sm:pb-16 sm:pt-8 min-[1328px]:px-0">
        <FlowStepper current={1} />
        <div className="grid grid-cols-1 gap-7 sm:mt-7 lg:grid-cols-[1fr_386px]">
          <div className="min-w-0 space-y-4">
            <div className="hidden items-baseline gap-3 sm:flex">
              <h1 className="font-heading text-[40px] leading-none">Keranjang</h1>
              {view && availQty > 0 ? <span className="text-[15px] text-muted">{availQty} barang dari {availKitchens} dapur</span> : null}
            </div>
            <h1 className="sr-only sm:hidden">Keranjang</h1>

            {empty ? (
              <Empty className="rounded-2xl border border-line bg-white py-14" title="Keranjangmu masih kosong"
                description="Pilih frozen food dari dapur UMKM, lalu checkout di sini."
                action={<Link href="/" className="inline-flex h-11 items-center rounded-[11px] bg-purple px-5 font-bold text-white">Mulai belanja</Link>} />
            ) : (
              <>
                <div className="flex gap-3 rounded-2xl bg-ice px-4 py-3.5 text-[15px] leading-relaxed text-ice-ink sm:px-5">
                  <Snowflake size={20} aria-hidden className="mt-0.5 hidden shrink-0 sm:block" />
                  <p>
                    <span className="sm:hidden">Produk dari dapur berbeda dikirim terpisah dengan box berpendingin. Ongkir dihitung per dapur di checkout.</span>
                    <span className="hidden sm:inline">Produk dari dapur berbeda dikirim terpisah dengan box berpendingin. Ongkir dihitung per dapur dan dijadwalkan tim Frosmart setelah pembayaran terverifikasi.</span>
                  </p>
                </div>
                {error && !view ? (
                  <div role="alert" className="rounded-2xl border border-line bg-white p-5">
                    <p className="font-bold">Keranjang belum bisa dimuat</p>
                    <p className="text-sm text-muted">{error instanceof ApiError ? error.message : "Periksa koneksi internetmu."}</p>
                    <Button size="sm" variant="outline" className="mt-3" onClick={() => refetch()}>Coba lagi</Button>
                  </div>
                ) : loading || !view ? (
                  <CartSkeleton />
                ) : (
                  view.kitchens.map((k) => <KitchenGroup key={k.id} k={k} editing={editing} />)
                )}
                <p className="px-1 text-sm text-muted sm:hidden">Pembayaran saat ini lewat transfer bank dan diverifikasi manual oleh tim Frosmart.</p>
              </>
            )}
          </div>

          {/* Ringkasan (desktop) */}
          {!empty ? (
            <aside className="hidden lg:block">
              <div className="sticky top-24 rounded-[18px] border border-line bg-white p-6 shadow-[0_10px_30px_-18px_rgb(28_26_39/0.25)]">
                <h2 className="text-[17px] font-bold">Ringkasan belanja</h2>
                <dl className="mt-3 space-y-2.5 border-b border-line pb-4 text-[15px]">
                  <div className="flex justify-between"><dt className="text-muted">Subtotal ({count} barang)</dt><dd>{view ? rupiah(view.subtotal) : "—"}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted">Ongkir berpendingin</dt><dd className="text-muted">dihitung di checkout</dd></div>
                </dl>
                <div className="flex items-baseline justify-between py-4">
                  <span className="font-bold">Total sementara</span>
                  <span className="font-heading text-[30px]">{view ? rupiah(view.subtotal) : "—"}</span>
                </div>
                <Button block size="lg" className="h-[52px] rounded-xl" disabled={count === 0} loading={going} onClick={checkout}>Lanjut ke checkout</Button>
                <div className="mt-4 flex gap-3 border-t border-line pt-3 text-[13px] leading-relaxed text-muted">
                  <span className="label-mono pt-0.5 text-purple">Info</span>
                  <p>Pembayaran saat ini lewat transfer bank dan diverifikasi manual oleh tim Frosmart.</p>
                </div>
              </div>
            </aside>
          ) : null}
        </div>
      </div>

      {/* Bar bawah (mobile & tablet) */}
      {!empty ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:hidden">
          <div className="mx-auto flex max-w-[1280px] items-center gap-3">
            <label className="flex items-center gap-2 font-semibold">
              <CheckBox checked={editing ? selectedIds.length === all.length && all.length > 0 : allSelected} label="Pilih semua barang"
                onChange={(v) => setSelected((editing ? all : available).map((i) => i.product_id), v)} />
              <span aria-hidden>Semua</span>
            </label>
            {editing ? (
              <Button className="ml-auto h-12 rounded-xl px-6" variant="outline" disabled={selectedIds.length === 0}
                onClick={() => { remove(selectedIds); setEditing(false); }}>
                Hapus ({selectedIds.length})
              </Button>
            ) : (
              <>
                <div className="ml-auto text-right">
                  <p className="text-[13px] text-muted">Total sementara</p>
                  <p className="text-[19px] font-extrabold leading-tight">{view ? rupiah(view.subtotal) : "—"}</p>
                </div>
                <Button size="lg" className="h-12 rounded-xl px-5" disabled={count === 0} loading={going} onClick={checkout}>Checkout ({count})</Button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}

export type { CartLine };
