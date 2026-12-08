import { PlaceholderChip, FROSMART_WA, phoneDisplay, waLink } from "@frosmart/ui";
import { SellerLogoutButton, SellerPasswordForm } from "@/components/seller/AuthForms";
import { SellerTitle } from "@/components/seller/Shell";
import { getSellerMe } from "@/lib/seller-server";

export const metadata = { title: "Akun" };

export default async function SellerAccountPage() {
  const me = (await getSellerMe())!;
  const k = me.kitchen;
  const rows: [string, React.ReactNode][] = [
    ["Dapur", k.name],
    ["Kota", k.city],
    ["Alamat jemput", k.pickup_address],
    ["PIC", `${k.pic_name} · ${phoneDisplay(k.pic_phone)}`],
    ["Rekening pencairan", k.payout_account_no ? `${k.payout_bank ?? ""} ${k.payout_account_no} a.n. ${k.payout_account_name ?? ""}` : <PlaceholderChip>[BANK · NO. REKENING · A.N.]</PlaceholderChip>],
  ];
  return (
    <>
      <SellerTitle title="Akun" sub={`Masuk sebagai ${me.member.name} · ${phoneDisplay(me.member.phone)}`} action={<SellerLogoutButton />} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section aria-labelledby="dapur-h" className="rounded-2xl border border-line bg-white p-5">
          <h2 id="dapur-h" className="text-lg font-bold">Data dapur</h2>
          <dl className="mt-3 divide-y divide-line text-[15px]">
            {rows.map(([t, d]) => (
              <div key={t} className="grid grid-cols-1 gap-0.5 py-2.5 min-[480px]:grid-cols-[150px_1fr] min-[480px]:gap-3">
                <dt className="text-muted">{t}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{d}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-muted">
            Data dapur, jadwal jemput, dan rekening diubah oleh tim Frosmart. Minta perubahan lewat{" "}
            <a href={waLink(FROSMART_WA, `Halo Frosmart, saya dari ${k.name}, ingin mengubah data dapur.`)} target="_blank" rel="noopener noreferrer" className="font-bold text-purple hover:underline">WhatsApp {phoneDisplay(FROSMART_WA)}</a>.
          </p>
        </section>
        <section aria-labelledby="sandi-h" className="rounded-2xl border border-line bg-white p-5">
          <h2 id="sandi-h" className="mb-4 text-lg font-bold">Ganti kata sandi</h2>
          <SellerPasswordForm />
        </section>
      </div>
    </>
  );
}
