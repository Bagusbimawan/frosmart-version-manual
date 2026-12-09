import { SellerHomeView } from "@/components/seller/Home";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Beranda" };

export default async function SellerHome() {
  const me = (await getSellerMe())!;
  return <SellerHomeView me={me} />;
}
