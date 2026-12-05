import Image from "next/image";
import { withBase } from "@/lib/base-path";

/** Sisi kiri halaman login admin (Admin-Login--*.jpg). Struk antrean hanya ilustrasi. */
export function AuthAside() {
  return (
    <div className="relative hidden overflow-hidden bg-purple-dark px-14 py-12 text-white lg:flex lg:flex-col">
      <Image src={withBase("/brand/logo-full-white.png")} alt="Frosmart" width={161} height={40} priority className="h-10 w-auto self-start" />
      <div aria-hidden className="absolute right-0 top-[74px] w-[242px] translate-x-0 rotate-[-3deg] rounded-l-md bg-paper px-5 py-5 font-mono text-[13px] leading-[1.75] text-ink shadow-[0_24px_40px_-20px_rgb(0_0_0/0.5)]">
        <p>ANTREAN HARI INI</p>
        <p>------------------</p>
        <p>Verifikasi bukti</p>
        <p>Pesan kurir</p>
        <p>Pengajuan dapur</p>
        <p>------------------</p>
        <p>08.00 – 20.00 WIB</p>
      </div>
      <div className="mt-auto">
        <p className="label-mono text-yellow">Panel admin · v{process.env.NEXT_PUBLIC_APP_VERSION}</p>
        <p className="font-heading mt-4 text-[48px] leading-[1.02]">Cek transfer,<br />atur kurir,<br />jaga rantai dingin.</p>
        <p className="mt-4 max-w-[420px] text-[16px] leading-relaxed text-white/80">Halaman ini khusus tim Frosmart. Semua tindakan tercatat di log aktivitas.</p>
      </div>
    </div>
  );
}
