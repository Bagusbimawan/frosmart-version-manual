import Link from "next/link";
import { FROSMART_WA, phoneDisplay } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";

export const LEGAL_UPDATED = "8 Desember 2026";

export function LegalPage({ title, intro, sections, other }: {
  title: string; intro: React.ReactNode; sections: { id: string; h: string; body: React.ReactNode }[]; other: { href: string; label: string };
}) {
  return (
    <>
      <MobileBackHeader title={title} />
      <article className="mx-auto max-w-[760px] px-4 py-6 sm:py-10">
        <h1 className="font-heading hidden text-[38px] leading-tight sm:block">{title}</h1>
        <p className="label-mono text-muted sm:mt-2">Berlaku sejak {LEGAL_UPDATED}</p>
        <div className="mt-5 text-[15.5px] leading-relaxed">{intro}</div>
        <nav aria-label="Daftar isi" className="mt-6 rounded-2xl border border-line bg-white p-4">
          <p className="text-sm font-bold">Daftar isi</p>
          <ol className="mt-2 grid list-decimal gap-1 pl-5 text-[15px] sm:grid-cols-2">
            {sections.map((s) => <li key={s.id}><a href={`#${s.id}`} className="text-purple hover:underline">{s.h}</a></li>)}
          </ol>
        </nav>
        {sections.map((s, i) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="mt-8 scroll-mt-20">
            <h2 id={`${s.id}-h`} className="font-heading text-[22px] sm:text-[26px]">{i + 1}. {s.h}</h2>
            <div className="legal mt-2 space-y-3 text-[15.5px] leading-relaxed [&_li]:mt-1.5 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">{s.body}</div>
          </section>
        ))}
        <div className="mt-10 rounded-2xl bg-ice p-4 text-[15px] text-ice-ink">
          Ada pertanyaan? Chat WhatsApp resmi Frosmart{" "}
          <a href={`https://wa.me/${FROSMART_WA}`} target="_blank" rel="noopener noreferrer" className="font-bold underline">{phoneDisplay(FROSMART_WA)}</a>.
          {" "}Baca juga <Link href={other.href} className="font-bold underline">{other.label}</Link>.
        </div>
      </article>
    </>
  );
}
