import Image from "next/image";
import Link from "next/link";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { apiGet } from "@/lib/api-server";
import type { Category } from "@/lib/types";

export const metadata = { title: "Kategori" };

/** Tab "Kategori": daftar semua kategori (belum ada screenshot khusus; mengikuti gaya kartu kategori Belanja.jpg). */
export default async function KategoriIndex() {
  const { items } = await apiGet<{ items: Category[] }>("/categories");
  return (
    <>
      <MobileBackHeader title="Kategori" backHref="/" />
      <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-8 min-[1328px]:px-0">
        <h1 className="font-heading hidden text-[40px] sm:block">Kategori</h1>
        <ul className="mt-0 grid grid-cols-2 gap-3 sm:mt-6 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
          {items.map((c) => (
            <li key={c.slug}>
              <Link href={`/kategori/${c.slug}`} className="relative flex aspect-[4/3] items-end overflow-hidden rounded-2xl bg-line p-3.5">
                {c.image ? <Image src={c.image} alt="" fill sizes="(max-width:640px) 50vw, 250px" className="object-cover" /> : null}
                <span className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
                <span className="relative">
                  <span className="block font-bold text-white">{c.name}</span>
                  <span className="block text-xs text-white/80">{c.product_count} produk</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
