import Link from "next/link";
import { Empty, Rating, temp } from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { apiGet } from "@/lib/api-server";
import type { SP } from "@/lib/filters";
import type { Review } from "@/lib/types";

export const metadata = { title: "Ulasan pembeli" };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** "Lihat semua ulasan" dari halaman produk / dapur. */
export default async function UlasanPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const product = one(sp.product), kitchen = one(sp.kitchen);
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const q = new URLSearchParams({ ...(product ? { product } : {}), ...(kitchen ? { kitchen } : {}), page: String(page) });
  const data = await apiGet<{ items: Review[]; total: number; page: number }>(`/reviews?${q}`);
  const back = product ? `/p/${product}` : kitchen ? `/dapur/${kitchen}` : "/";
  const pages = Math.ceil(data.total / 10);
  const link = (p: number) => `/ulasan?${new URLSearchParams({ ...(product ? { product } : {}), ...(kitchen ? { kitchen } : {}), page: String(p) })}`;
  return (
    <>
      <MobileBackHeader title="Ulasan pembeli" backHref={back} />
      <div className="mx-auto max-w-[760px] px-4 py-5 sm:py-8">
        <Link href={back} className="hidden text-sm font-bold text-purple hover:underline sm:inline">← Kembali</Link>
        <h1 className="font-heading mt-2 hidden text-[34px] sm:block">Ulasan pembeli</h1>
        {data.items.length === 0 ? (
          <Empty title="Belum ada ulasan" description="Ulasan muncul setelah pembeli menerima pesanan." />
        ) : (
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-white px-5">
            {data.items.map((r) => (
              <li key={r.id} className="py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{r.user_name}</span>
                  <Rating value={r.rating} size={13} showValue={false} />
                  {!product ? <Link href={`/p/${r.product_slug}`} className="text-sm text-muted hover:underline">· {r.product_name}</Link> : null}
                </div>
                <p className="mt-1 text-[15px] leading-relaxed">{r.body}</p>
                {r.arrival_temp != null ? <span className="num mt-2 inline-block rounded-md bg-ice px-2 py-0.5 text-xs font-semibold text-ice-ink">Tiba {temp(r.arrival_temp)}</span> : null}
                {r.admin_reply ? <p className="mt-2 rounded-lg bg-bg p-3 text-sm"><b>Balasan Frosmart:</b> {r.admin_reply}</p> : null}
              </li>
            ))}
          </ul>
        )}
        {pages > 1 ? (
          <nav aria-label="Halaman ulasan" className="mt-4 flex justify-center gap-2">
            {page > 1 ? <Link href={link(page - 1)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-bold">Sebelumnya</Link> : null}
            {page < pages ? <Link href={link(page + 1)} className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-bold">Berikutnya</Link> : null}
          </nav>
        ) : null}
      </div>
    </>
  );
}
