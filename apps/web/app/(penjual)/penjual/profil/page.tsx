import { SellerProfile } from "@/components/seller/Profile";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Profil dapur" };

export default async function SellerProfilePage() {
  const me = (await getSellerMe())!;
  return <SellerProfile me={me} />;
}
