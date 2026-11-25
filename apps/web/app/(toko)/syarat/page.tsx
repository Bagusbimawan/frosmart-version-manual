import { PlaceholderChip } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";

export const metadata = { title: "Syarat & Ketentuan" };

/** Isi dokumen hukum belum diberikan pemilik — jangan dikarang. */
export default function Page() {
  return (
    <>
      <MobileBackHeader title="Syarat & Ketentuan" />
      <div className="mx-auto max-w-[760px] px-4 py-6 sm:py-10">
        <h1 className="font-heading hidden text-[34px] sm:block">Syarat & Ketentuan</h1>
        <p className="mt-4"><PlaceholderChip>[ISI SYARAT & KETENTUAN]</PlaceholderChip></p>
        <p className="mt-3 text-sm text-muted">Teks ini akan diisi oleh pemilik Frosmart.</p>
      </div>
    </>
  );
}
