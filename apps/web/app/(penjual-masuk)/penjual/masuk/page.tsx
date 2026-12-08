import { redirect } from "next/navigation";
import { SellerAuthShell, SellerLoginForm } from "@/components/seller/AuthForms";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Masuk portal penjual", robots: { index: false } };

export default async function SellerLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await getSellerMe();
  if (me) redirect(me.member.must_change_password ? "/penjual/ganti-sandi" : "/penjual");
  const n = (await searchParams).next;
  return (
    <SellerAuthShell title="Portal penjual" subtitle="Masuk untuk mengelola pesanan, produk, dan pencairan dapurmu.">
      <SellerLoginForm next={(Array.isArray(n) ? n[0] : n) ?? null} />
    </SellerAuthShell>
  );
}
