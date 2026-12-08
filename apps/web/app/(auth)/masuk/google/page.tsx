import { AuthShell } from "@/components/auth/AuthShell";
import { GoogleFinish } from "@/components/auth/google";

export const metadata = { title: "Masuk dengan Google", robots: { index: false } };

export default function GoogleFinishPage() {
  return (
    <AuthShell title="Satu langkah lagi" subtitle="Lengkapi akun Frosmart-mu untuk masuk dengan Google.">
      <GoogleFinish />
    </AuthShell>
  );
}
