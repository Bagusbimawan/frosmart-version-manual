import { Suspense } from "react";
import { DesktopHeader } from "@/components/layout/Chrome";
import { CartSync } from "@/components/cart/CartSync";
import { getMe } from "@/lib/api-server";

/** Alur beli: keranjang → checkout → transfer & bukti → verifikasi. Tanpa footer & tab bar. */
export default async function AlurLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  return (
    <>
      <a href="#konten" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold">
        Lewati ke konten
      </a>
      <Suspense fallback={<div className="hidden h-[72px] border-b border-line bg-white sm:block" />}>
        <DesktopHeader user={me ? { name: me.name, unread: me.counts.notifikasi } : null} variant="flow" />
      </Suspense>
      <main id="konten" className="min-h-[calc(100dvh-72px)]">{children}</main>
      <CartSync loggedIn={!!me} />
    </>
  );
}
