import { redirect } from "next/navigation";
import { SellerAuthShell, SellerPasswordForm } from "@/components/seller/AuthForms";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Buat kata sandi", robots: { index: false } };

export default async function SellerFirstPasswordPage() {
  const me = await getSellerMe();
  if (!me) redirect("/penjual/masuk");
  if (!me.member.must_change_password) redirect("/penjual");
  return (
    <SellerAuthShell title="Buat kata sandi" subtitle={`Halo ${me.member.name}. Ganti sandi sementara dari admin dengan kata sandimu sendiri untuk mulai memakai portal ${me.kitchen.name}.`}>
      <SellerPasswordForm first />
    </SellerAuthShell>
  );
}
