import Image from "next/image";
import Link from "next/link";
import { Check } from "lucide-react";
import { FROSMART_WA, phoneDisplay, waLink } from "@frosmart/ui";
import { SellerActivationForm, type InviteInfo } from "@/components/seller/AuthForms";
import { apiGet, ApiError } from "@/lib/api-server";

// Token ada di URL: jangan kirim sebagai referrer ke tautan luar (wa.me).
export const metadata = { title: "Aktifkan akun dapur", robots: { index: false }, referrer: "no-referrer" as const };

export default async function SellerActivationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let info: InviteInfo | null = null;
  let error = "";
  try {
    info = await apiGet<InviteInfo>(`/kitchen/invites/${encodeURIComponent(token)}`, { notFoundOn404: false });
  } catch (e) {
    error = e instanceof ApiError ? e.message : "Tautan belum bisa dibuka. Coba lagi beberapa saat.";
  }
  return (
    <div className="grid min-h-dvh bg-bg lg:grid-cols-[52%_1fr]">
      <aside className="relative hidden overflow-hidden lg:block">
        <Image src="/img/auth.jpg" alt="" fill priority sizes="52vw" className="object-cover" />
        <div className="absolute inset-0 bg-purple-dark/70" />
        <div className="relative flex h-full flex-col justify-between p-14 text-white">
          <Image src="/brand/logo-full-white.png" alt="Frosmart" width={170} height={42} className="h-10 w-auto self-start" />
          <div>
            <p className="label-mono text-[13px] font-semibold tracking-[.14em] text-yellow">DASHBOARD MITRA DAPUR</p>
            <p className="mt-3 font-heading text-[52px] leading-[1.02]">Masak, kemas,<br />biar Frosmart yang antar.</p>
            <ul className="mt-5 space-y-1.5 text-[16px]">
              {["Lihat pesanan & jadwal jemput hari ini", "Atur stok tanpa perlu chat admin", "Ajukan pencairan kapan saja"].map((t) => (
                <li key={t} className="flex items-center gap-2"><Check className="size-4 text-yellow" aria-hidden />{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
      <main id="konten" className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-[470px]">
          <Link href="/" className="mb-8 inline-block lg:hidden"><Image src="/brand/logo-full.png" alt="Frosmart" width={129} height={32} priority className="h-8 w-auto" /></Link>
          {info ? <SellerActivationForm token={token} info={info} /> : (
            <div role="alert">
              <h1 className="font-heading text-[30px] leading-tight">Tautan tidak bisa dipakai</h1>
              <p className="mt-2 text-[15px] text-muted">{error}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/penjual/masuk" className="inline-flex h-12 items-center rounded-xl bg-purple px-5 font-bold text-white">Ke halaman masuk</Link>
                <a href={waLink(FROSMART_WA, "Halo admin Frosmart, tautan aktivasi portal penjual saya tidak bisa dipakai. Mohon kirim tautan baru.")} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-12 items-center rounded-xl border border-line px-5 font-bold">Minta tautan baru · {phoneDisplay(FROSMART_WA)}</a>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
