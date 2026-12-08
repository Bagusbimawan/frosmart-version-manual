import { AuthShell } from "@/components/auth/AuthShell";
import { AuthTabs, RegisterForm } from "@/components/auth/forms";
import { GoogleSignIn } from "@/components/auth/google";
import { apiGet } from "@/lib/api-server";
import type { SP } from "@/lib/filters";

export const metadata = { title: "Daftar" };

export default async function DaftarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const n = (await searchParams).next;
  const next = (Array.isArray(n) ? n[0] : n) ?? null;
  const google = await apiGet<{ google: boolean }>("/auth/providers").then((p) => p.google).catch(() => false);
  return (
    <AuthShell title="Daftar akun pembeli" subtitle="Gratis. Cukup nama, nomor WhatsApp, dan kata sandi.">
      <AuthTabs active="daftar" next={next} />
      {google ? <GoogleSignIn next={next} label="Daftar dengan Google" /> : null}
      <RegisterForm next={next} />
    </AuthShell>
  );
}
