"use client";

import { useEffect } from "react";
import { mergeGuestCart, reloadServerCart, useCart } from "@/lib/cart";

/**
 * Menyelaraskan keranjang browser dengan sesi:
 * - login & belum sinkron → gabungkan keranjang tamu ke server;
 * - login & sudah sinkron → ambil ulang dari server (bisa berubah dari perangkat lain);
 * - tidak login tapi masih memegang keranjang akun → kosongkan (sesi berakhir/keluar).
 */
export function CartSync({ loggedIn }: { loggedIn: boolean }) {
  useEffect(() => {
    const st = useCart.getState();
    if (loggedIn) (st.server ? reloadServerCart() : mergeGuestCart()).catch(() => undefined);
    else if (st.server) st.clear();
  }, [loggedIn]);
  return null;
}
