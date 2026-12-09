import { SellerPayouts } from "@/components/seller/Payouts";
import { SellerTitle } from "@/components/seller/Shell";

export const metadata = { title: "Pencairan" };

export default function SellerPayoutsPage() {
  return (
    <>
      <SellerTitle title="Pencairan" sub="Periode Senin–Minggu, dibayar Senin berikutnya ke rekening dapur. Dihitung dari harga distributor × jumlah terjual pada pesanan yang sudah selesai." />
      <SellerPayouts />
    </>
  );
}
