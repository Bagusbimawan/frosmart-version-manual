import { cn } from "@frosmart/ui";
import type { SellerShipment } from "@/lib/seller";
import { dayMonth, hhmm } from "./fmt";

// Code 128 set B: pola lebar batang/spasi per nilai 0–106 (106 = stop, 7 elemen).
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];

/** Barcode Code 128-B (SVG) untuk label kiriman. Isi = nomor pesanan + kiriman. */
export function Barcode({ value, className, height = 44 }: { value: string; className?: string; height?: number }) {
  const codes = [104, ...Array.from(value).map((c) => Math.min(Math.max(c.charCodeAt(0) - 32, 0), 94))];
  const check = codes.reduce((sum, c, i) => sum + c * (i === 0 ? 1 : i), 0) % 103;
  const all = [...codes, check, 106];
  const rects: { x: number; w: number }[] = [];
  let x = 10;
  for (const c of all) {
    const p = PATTERNS[c]!;
    for (let i = 0; i < p.length; i++) {
      const w = Number(p[i]);
      if (i % 2 === 0) rects.push({ x, w });
      x += w;
    }
  }
  const width = x + 10;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Barcode ${value}`} className={className}>
      {rects.map((r, i) => <rect key={i} x={r.x} y={0} width={r.w} height={height} fill="currentColor" />)}
    </svg>
  );
}

export const labelCode = (s: SellerShipment) => `${s.order_no}-K${s.seq}`;

/** Label kiriman (Penjual-PesananMasuk.jpg): tanpa alamat lengkap — alamat dipegang admin & kurir. */
export function ShipmentLabel({ s, kitchenName, className, tilt }: { s: SellerShipment; kitchenName: string; className?: string; tilt?: boolean }) {
  const short = s.order_no.replace(/^ORD-\d+-/, "ORD-…");
  return (
    <div className={cn("bg-white p-4 font-mono text-[13px] font-semibold uppercase leading-snug text-ink shadow-[0_6px_18px_rgba(28,26,39,.12)]", tilt && "-rotate-1", className)}>
      <div className="flex justify-between"><span>Frosmart</span><span>Beku −18 °C</span></div>
      <p className="mt-1 text-[20px] normal-case tracking-tight">{short} · K{s.seq}/{s.shipment_count}</p>
      <div className="mt-2 border-t border-dashed border-ink/30 pt-2">
        <p>Ke {s.buyer_first_name}</p><p>{s.buyer_city}</p>
      </div>
      <div className="mt-2 border-t border-dashed border-ink/30 pt-2">
        <p>Dari {kitchenName}</p>
        <p>Jemput {s.pickup_at ? `${dayMonth(s.pickup_at)} ${hhmm(s.pickup_at)}` : "— (diatur admin)"}</p>
        <p>Isi {s.packs} pak · {s.ice_gel_packs} ice gel</p>
      </div>
      <Barcode value={labelCode(s)} className="mt-2 h-11 w-full" />
    </div>
  );
}
