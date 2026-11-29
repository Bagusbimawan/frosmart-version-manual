import { Shell } from "@/components/Shell";
import { requireAdmin } from "@/lib/api-server";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAdmin();
  return <Shell me={me}>{children}</Shell>;
}
