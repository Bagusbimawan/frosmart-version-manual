import { AuthShell } from "@/components/auth/AuthShell";
import { AuthTabs, LoginForm } from "@/components/auth/forms";
import type { SP } from "@/lib/filters";

export const metadata = { title: "Masuk" };

export default async function MasukPage({ searchParams }: { searchParams: Promise<SP> }) {
  const n = (await searchParams).next;
  const next = (Array.isArray(n) ? n[0] : n) ?? null;
  return (
    <AuthShell title="Masuk" subtitle="Lanjutkan belanja dan pantau pesananmu.">
      <AuthTabs active="masuk" next={next} />
      <LoginForm next={next} />
    </AuthShell>
  );
}
