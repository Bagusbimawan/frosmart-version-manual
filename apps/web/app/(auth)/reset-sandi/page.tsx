import { AuthShell } from "@/components/auth/AuthShell";
import { ResetForm } from "@/components/auth/forms";

export const metadata = { title: "Atur kata sandi baru" };

export default function ResetPage() {
  return (
    <AuthShell title="Kata sandi baru" subtitle="Buat kata sandi baru untuk akunmu.">
      <ResetForm />
    </AuthShell>
  );
}
