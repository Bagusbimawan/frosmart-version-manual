import Image from "next/image";
import Link from "next/link";
import { Check } from "lucide-react";

/** Masuk--*.jpg: foto + slogan di kiri (desktop), form di kanan. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh sm:grid sm:grid-cols-[52%_1fr]">
      <aside className="relative hidden overflow-hidden sm:block">
        <Image src="/img/auth.jpg" alt="" fill priority sizes="52vw" className="object-cover" />
        <div className="absolute inset-0 bg-purple-dark/70" />
        <div className="relative flex h-full flex-col justify-between p-12 text-white">
          <Link href="/" aria-label="Frosmart, ke beranda">
            <Image src="/brand/logo-full-white.png" alt="Frosmart" width={153} height={38} className="h-[38px] w-auto" />
          </Link>
          <div>
            <p className="font-heading text-[44px] leading-[1.05]">Frozen food UMKM,<br />sampai tetap beku.</p>
            <ul className="mt-5 space-y-2 text-[15px] text-white/90">
              {["Pantau status pembayaran & pengiriman", "Simpan alamat untuk checkout cepat", "Kabar langsung lewat WhatsApp"].map((t) => (
                <li key={t} className="flex items-center gap-2.5"><Check size={16} className="text-yellow" aria-hidden />{t}</li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
      <main id="konten" className="flex flex-col">{children}</main>
    </div>
  );
}
