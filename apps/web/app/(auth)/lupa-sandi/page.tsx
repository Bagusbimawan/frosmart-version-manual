import { AuthShell } from "@/components/auth/AuthShell";
import { ForgotForm } from "@/components/auth/forms";

export const metadata = { title: "Lupa kata sandi" };

export default function LupaPage() {
  return (
    <AuthShell title="Lupa kata sandi" subtitle="Tidak apa-apa, kita atur ulang.">
      <ForgotForm />
    </AuthShell>
  );
}
