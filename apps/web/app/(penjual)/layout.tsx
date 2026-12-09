import { redirect } from "next/navigation";
import { SellerShell } from "@/components/seller/Shell";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: { default: "Portal penjual", template: "%s · Portal penjual Frosmart" }, robots: { index: false } };

export default async function SellerLayout({ children }: { children: React.ReactNode }) {
  const me = await getSellerMe();
  if (!me) redirect("/penjual/masuk");
  if (me.member.must_change_password) redirect("/penjual/ganti-sandi");
  const k = me.kitchen;
  return (
    <SellerShell info={{
      kitchenName: k.name, city: k.city, status: k.status, image: k.image, memberName: me.member.name,
      badges: me.badges ?? { orders: 0, products: 0, complaints: 0 },
    }}>{children}</SellerShell>
  );
}
