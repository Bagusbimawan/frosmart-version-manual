import { MobileAccountMenu } from "@/components/account/Sidebar";
import { ProfileView } from "@/components/account/Profile";
import { getMe } from "@/lib/api-server";

export const metadata = { title: "Akun" };

/** Mobile: menu akun (Akun-M--menu). Desktop: langsung profil (Akun--profil). */
export default async function AkunPage() {
  const me = (await getMe())!;
  return (
    <>
      <MobileAccountMenu me={me} />
      <div className="hidden sm:block"><ProfileView me={me} /></div>
    </>
  );
}
