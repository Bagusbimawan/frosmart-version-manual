import { MobileBackHeader } from "@/components/layout/Chrome";
import { ProfileView } from "@/components/account/Profile";
import { getMe } from "@/lib/api-server";

export const metadata = { title: "Profil" };

export default async function ProfilPage() {
  const me = (await getMe())!;
  return (
    <>
      <MobileBackHeader title="Profil" backHref="/akun" />
      <ProfileView me={me} />
    </>
  );
}
