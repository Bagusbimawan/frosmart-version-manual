"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { Check, X } from "lucide-react";
import { BottomSheet, Button, rupiah } from "@frosmart/ui";
import { cartCount, cartKitchenCount, useCart, type CartLine } from "@/lib/cart";

/** Baris terakhir yang ditambahkan (untuk popover desktop / bottom sheet mobile). */
export const useAdded = create<{ last: (CartLine & { addedQty: number }) | null; show: (l: CartLine, addedQty: number) => void; hide: () => void }>((set) => ({
  last: null,
  show: (l, addedQty) => set({ last: { ...l, addedQty } }),
  hide: () => set({ last: null }),
}));

function useIsMobile() {
  const [m, setM] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

/** Produk--ditambah.jpg (desktop) & Produk-M--ditambah.jpg (mobile). */
export function AddedToCart() {
  const last = useAdded((s) => s.last);
  const hide = useAdded((s) => s.hide);
  const lines = useCart((s) => s.lines);
  const mobile = useIsMobile();
  const count = cartCount(lines);
  const kitchens = cartKitchenCount(lines);

  useEffect(() => {
    if (!last || mobile) return;
    const t = setTimeout(hide, 8000);
    return () => clearTimeout(t);
  }, [last, mobile, hide]);

  if (!last) return null;

  const body = (
    <>
      <div className="flex items-center gap-3">
        {last.image ? <Image src={last.image} alt="" width={56} height={56} className="size-14 rounded-lg object-cover" /> : null}
        <div className="min-w-0">
          <p className="truncate font-bold">{last.name}</p>
          <p className="text-sm text-muted">{last.addedQty} × {rupiah(last.price)}{mobile ? "" : ` · ${last.kitchenName}`}</p>
        </div>
      </div>
      {kitchens > 1 ? (
        <p className="mt-3 rounded-xl bg-ice px-3 py-2.5 text-[13px] text-ice-ink">
          {mobile ? "Keranjangmu" : "Keranjang"} berisi produk dari {kitchens} dapur, jadi dikirim dalam {kitchens} {mobile ? "paket" : "paket berpendingin"}.
        </p>
      ) : null}
    </>
  );

  const actions = (
    <div className="grid grid-cols-2 gap-2">
      <Button variant="outline" onClick={hide}>Lanjut belanja</Button>
      <Link href="/keranjang" onClick={hide} className="inline-flex h-11 items-center justify-center rounded-[11px] bg-purple px-4 text-[15px] font-bold text-white hover:bg-[#5b21b6]">
        {mobile ? `Ke keranjang (${count})` : `Lihat keranjang (${count})`}
      </Link>
    </div>
  );

  if (mobile) {
    return (
      <BottomSheet open onClose={hide} title={<span className="flex items-center gap-2"><Check size={18} className="text-success" aria-hidden />Ditambahkan ke keranjang</span>} footer={actions}>
        {body}
      </BottomSheet>
    );
  }
  return (
    <div role="status" className="fixed right-6 top-[84px] z-40 w-[412px] animate-toast-in rounded-2xl border border-line bg-white p-4 shadow-pop">
      <div className="mb-3 flex items-center gap-2">
        <span className="grid size-5 place-items-center rounded-full bg-success-soft text-success" aria-hidden><Check size={13} strokeWidth={3} /></span>
        <p className="flex-1 font-bold">Ditambahkan ke keranjang</p>
        <button type="button" onClick={hide} aria-label="Tutup" className="rounded p-1 text-muted hover:bg-bg"><X size={16} /></button>
      </div>
      {body}
      <div className="mt-3">{actions}</div>
    </div>
  );
}
