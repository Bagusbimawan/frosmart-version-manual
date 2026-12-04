import { redirect } from "next/navigation";
import { AccountSidebar } from "@/components/account/Sidebar";
import { getMe } from "@/lib/api-server";

export default async function AkunLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) redirect("/masuk?next=/akun");
  return (
    <div className="mx-auto max-w-[1280px] sm:grid sm:grid-cols-[260px_1fr] sm:gap-7 sm:px-6 sm:pt-7 min-[1328px]:px-0">
      <div className="hidden sm:block"><AccountSidebar me={me} /></div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
