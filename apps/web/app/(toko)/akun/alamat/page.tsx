import { AddressBook } from "@/components/account/Addresses";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { apiGet } from "@/lib/api-server";
import type { Address, City } from "@/lib/types";

export const metadata = { title: "Buku alamat" };

export default async function AlamatPage() {
  const [a, c] = await Promise.all([apiGet<{ items: Address[] }>("/me/addresses"), apiGet<{ items: City[] }>("/cities")]);
  return (
    <>
      <MobileBackHeader title="Buku alamat" backHref="/akun" />
      <AddressBook addresses={a.items} cities={c.items} />
    </>
  );
}
