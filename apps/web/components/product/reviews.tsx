import Link from "next/link";
import { Rating, temp } from "@frosmart/ui";
import type { ReviewSummary } from "@/lib/types";

const BULAN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const dayMonth = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000); // WIB
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]}`;
};

/** Kartu "Ulasan pembeli" (Produk--belum.jpg) / "Ulasan untuk dapur ini" (Dapur.jpg). */
export function ReviewsCard({ title, summary, allHref, hideTitleOnMobile }: { title: string; summary: ReviewSummary; allHref: string; hideTitleOnMobile?: boolean }) {
  return (
    <section aria-label={title} className="rounded-2xl border border-line bg-white p-5 sm:p-6">
      <h2 className={hideTitleOnMobile ? "mb-3 hidden text-[17px] font-bold sm:block" : "mb-3 text-[17px] font-bold"}>{title}</h2>
      {summary.count > 0 ? (
        <>
          <div className="flex items-center gap-4 border-b border-line pb-4">
            <span className="font-heading text-[40px] leading-none">{summary.avg.toFixed(1).replace(".", ",")}</span>
            <div>
              <Rating value={summary.avg} size={18} showValue={false} />
              <p className="text-[13px] text-muted">
                {summary.count} ulasan{summary.frozen_pct != null ? ` · ${summary.frozen_pct}% tiba masih beku` : ""}
              </p>
            </div>
          </div>
          <ul className="divide-y divide-line">
            {summary.items.map((r) => (
              <li key={r.id} className="py-4">
                <div className="flex items-center gap-2">
                  <span className="font-bold">{r.user_name}</span>
                  <Rating value={r.rating} size={13} showValue={false} />
                  <span className="num ml-auto text-[13px] text-muted">{dayMonth(r.created_at)}</span>
                </div>
                <p className="mt-1 text-[15px] leading-relaxed">{r.body}</p>
                {r.arrival_temp != null ? (
                  <span className="num mt-2 inline-block rounded-md bg-ice px-2 py-0.5 text-xs font-semibold text-ice-ink">Tiba {temp(r.arrival_temp)}</span>
                ) : null}
              </li>
            ))}
          </ul>
          <Link href={allHref} className="text-sm font-bold text-purple hover:underline">Lihat semua {summary.count} ulasan</Link>
        </>
      ) : (
        <p className="text-sm text-muted">Belum ada ulasan. Ulasan muncul setelah pembeli menerima pesanan.</p>
      )}
    </section>
  );
}
