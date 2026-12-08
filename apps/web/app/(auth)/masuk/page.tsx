import { AuthShell } from "@/components/auth/AuthShell";
import { AuthTabs, LoginForm } from "@/components/auth/forms";
import { GoogleSignIn } from "@/components/auth/google";
import { apiGet } from "@/lib/api-server";
import type { SP } from "@/lib/filters";

export const metadata = { title: "Masuk" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function MasukPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const next = one(sp.next);
  const google = await apiGet<{ google: boolean }>("/auth/providers").then((p) => p.google).catch(() => false);
  return (
    <AuthShell title="Masuk" subtitle="Lanjutkan belanja dan pantau pesananmu.">
      <AuthTabs active="masuk" next={next} />
      {google ? <GoogleSignIn next={next} error={one(sp.google)} /> : null}
      <LoginForm next={next} />
    </AuthShell>
  );
}
