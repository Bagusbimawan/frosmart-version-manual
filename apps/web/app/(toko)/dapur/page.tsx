import Image from "next/image";
import Link from "next/link";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { apiGet } from "@/lib/api-server";
import type { KitchenCard } from "@/lib/types";

export const metadata = { title: "Dapur mitra" };

export default async function DapurIndex() {
  const { items } = await apiGet<{ items: KitchenCard[] }>("/kitchens");
  return (
    <>
      <MobileBackHeader title="Dapur mitra" />
      <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-8 min-[1328px]:px-0">
        <h1 className="font-heading hidden text-[40px] sm:block">Dapur mitra</h1>
        <ul className="grid grid-cols-1 gap-3 sm:mt-6 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {items.map((k) => (
            <li key={k.slug} className="min-w-0">
              <Link href={`/dapur/${k.slug}`} className="flex items-center gap-3.5 rounded-2xl border border-line bg-white p-4 hover:border-ink/30">
                <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-line">
                  {k.image ? <Image src={k.image} alt="" fill sizes="56px" className="object-cover" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{k.name}</span>
                  <span className="block truncate text-sm text-muted">{k.area || k.city} · {k.product_count} produk · jemput {k.pickup.days_short} {k.pickup.time}</span>
                </span>
                <span className="text-sm font-bold text-purple">Lihat</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
