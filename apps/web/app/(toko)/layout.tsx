import { Suspense } from "react";
import { DesktopHeader, Footer, TabBar } from "@/components/layout/Chrome";
import { CartSync } from "@/components/cart/CartSync";
import { AddedToCart } from "@/components/product/added";
import { getMe } from "@/lib/api-server";

export default async function TokoLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  return (
    <>
      <a href="#konten" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold">
        Lewati ke konten
      </a>
      <Suspense fallback={<div className="hidden h-[72px] border-b border-line bg-white sm:block" />}>
        <DesktopHeader user={me ? { name: me.name, unread: me.counts.notifikasi } : null} />
      </Suspense>
      <main id="konten">{children}</main>
      <Footer />
      <Suspense><TabBar /></Suspense>
      <AddedToCart />
      <CartSync loggedIn={!!me} />
    </>
  );
}
