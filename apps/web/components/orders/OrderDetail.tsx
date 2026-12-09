import Image from "next/image";
import Link from "next/link";
import {
  Chip, DashedTimeline, PlaceholderChip, StatusStepper, cn, dateTimeWIB, rupiah, shortDateTime, splitUniqueDigits, timeWIB,
} from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import type { OrderDetail as D, ShipmentView } from "@/lib/types";
import { waOrderHelp, waTransferHelp } from "@/lib/wa";
import { CancelOrderButton, ConfirmReceivedButton, DeadlineCountdown } from "./actions";
import { BuyAgain } from "./shared";
import { btnOutline, btnPrimary, btnWa, displayChip, shipmentChip } from "./status";

const STEP: Record<string, number> = { bayar: 0, verifikasi: 1, ditolak: 1, diterima: 2, dikemas: 3, dikirim: 4, sampai: 5, selesai: 6, batal: 1 };

const waHelp = waOrderHelp;

const dayTime = (iso: string) => shortDateTime(iso).replace(" · ", ", ");

function Info({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 flex gap-2.5 text-[13px] text-muted"><span className="label-mono pt-px text-purple">Info</span><span>{children}</span></p>;
}

function pickupText(s: ShipmentView) {
  if (s.pickup_at) return dayTime(s.pickup_at);
  return s.slot_time ? `dijadwalkan admin (jemput ${s.slot_time})` : "dijadwalkan admin";
}

/** Kartu "SEKARANG" sesuai status (StatusPesanan--*). */
function Now({ d }: { d: D }) {
  const p = d.payment;
  const key = p.display.key;
  const no = p.order_no;
  const ships = d.shipments;
  const box = (tone: string, children: React.ReactNode) => (
    <section aria-labelledby="sekarang-h" className={cn("rounded-[18px] border p-5 sm:px-6 sm:py-6", tone)}>
      <p className="label-mono text-[11px] text-muted">Sekarang</p>
      {children}
    </section>
  );
  const h = (t: React.ReactNode) => <h2 id="sekarang-h" className="font-heading mt-1 text-[24px] leading-tight sm:text-[28px]">{t}</h2>;

  switch (key) {
    case "bayar": {
      const [head, tail] = splitUniqueDigits(p.total_transfer);
      return box("border-[#f0c94d] bg-[#fffbee]", <>
        {h(<>Transfer sebelum {dayTime(p.pay_deadline)} WIB</>)}
        <p className="mt-2 text-[15px]">Transfer <b>tepat sampai 3 digit terakhir</b> supaya admin mudah mencocokkan dana. Setelah transfer, unggah buktinya.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="font-heading text-[34px] leading-none">{head}<span className="rounded-md bg-yellow px-0.5 text-purple">{tail}</span></span>
          <DeadlineCountdown deadline={p.pay_deadline} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <Link href={`/bayar/${no}`} className={btnPrimary}>Lihat cara transfer &amp; unggah bukti</Link>
          <CancelOrderButton orderNo={no} className="h-11 border-line" />
        </div>
        <Info>Belum transfer sampai batas waktu? Pesanan batal otomatis dan stok dikembalikan.</Info>
      </>);
    }
    case "verifikasi":
      return box("border-[#d8ccf6] bg-[#f7f4fe]", <>
        {h("Bukti transfer sedang dicek admin")}
        <p className="mt-2 text-[15px] leading-relaxed">Admin mencocokkan nominal dengan mutasi rekening. Biasanya selesai kurang dari 1 jam pada jam {p.verification_hours}. Bukti yang masuk di luar jam itu dicek mulai 08.00 besok.</p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          {p.proof?.url ? <a href={p.proof.url} target="_blank" rel="noopener noreferrer" className={cn(btnOutline, "border-line")}>Lihat bukti yang dikirim</a> : null}
          <Link href={`/bayar/${no}?ganti=1`} className={cn(btnOutline, "border-line")}>Ganti bukti</Link>
        </div>
        <Info>Kamu akan dapat kabar begitu pembayaran diterima.</Info>
      </>);
    case "ditolak":
      return box("border-[#f3c9a8] bg-[#fffaf5]", <>
        {h("Bukti belum bisa diterima")}
        <div className="mt-3 rounded-xl border border-[#f3c9a8] bg-white px-4 py-3">
          <p className="label-mono text-warn">Catatan admin{p.proof?.reviewed_at ? ` · ${timeWIB(p.proof.reviewed_at)}` : ""}</p>
          <p className="mt-1 text-[15px]">{p.proof?.reject_note || p.proof?.reject_reason || "Bukti belum bisa dicocokkan dengan mutasi rekening."}</p>
        </div>
        <p className="mt-3 text-[15px]">Batas waktu tetap {dayTime(p.pay_deadline)} WIB. Kalau ada kendala, chat admin.</p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <Link href={`/bayar/${no}`} className={btnPrimary}>Unggah bukti baru</Link>
          <a href={waTransferHelp(no)} target="_blank" rel="noopener noreferrer" className={btnWa}>Chat admin</a>
        </div>
        <Info>Bukti bisa ditolak kalau nominal kurang, nama rekening tujuan berbeda, atau gambar tidak terbaca.</Info>
      </>);
    case "diterima":
      return box("border-[#bfe5cd] bg-[#f3fbf6]", <>
        {h("Pembayaran diterima, pesanan diteruskan ke dapur")}
        <p className="mt-2 text-[15px]">Dana {rupiah(p.total_transfer)} sudah masuk. Tim Frosmart sedang menjadwalkan jemput dengan kurir berpendingin.</p>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ships.map((s) => (
            <div key={s.seq} className="rounded-xl border border-line bg-white px-4 py-3">
              <p className="text-[13px] text-muted">Kiriman {s.seq} · {s.kitchen_name}</p>
              <p className="font-bold">Jemput {pickupText(s)}</p>
            </div>
          ))}
        </div>
        <div className="mt-4"><Link href="/pesanan" className={cn(btnOutline, "border-line")}>Kembali ke Pesanan saya</Link></div>
        <Info>Jadwal bisa bergeser kalau dapur atau kurir berhalangan. Kami kabari lewat WhatsApp.</Info>
      </>);
    case "dikemas":
      return box("border-[#c7dceb] bg-[#f2f8fb]", <>
        {h("Dapur sedang mengemas pesananmu")}
        <p className="mt-2 text-[15px]">Produk dikemas beku dalam box berpendingin dengan ice gel. Admin akan memasukkan nomor resi, nama kurir, dan suhu saat jemput.</p>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px]">
          {ships.map((s) => <li key={s.seq}>Kiriman {s.seq} {s.status === "dikemas" || s.status === "menunggu_jadwal" ? `dijemput ${pickupText(s)}` : shipmentChip(s, key).toLowerCase()}</li>)}
        </ul>
        <div className="mt-4"><Link href={`/pesanan/${no}/lacak`} className={cn(btnOutline, "border-line")}>Lihat detail pengiriman</Link></div>
        <Info>Pastikan ada yang menerima di alamat. Produk beku sebaiknya langsung masuk freezer.</Info>
      </>);
    case "dikirim": {
      const s = ships.find((x) => x.status === "dikirim") ?? ships.find((x) => x.status === "diterima") ?? ships[0]!;
      const others = ships.filter((x) => x.seq !== s.seq && (x.status === "dikemas" || x.status === "menunggu_jadwal"));
      const jemput = s.temps.find((t) => t.stage === "jemput");
      return box("border-[#c7dceb] bg-[#f2f8fb]", <>
        {h(`Kiriman ${s.seq} sedang diantar`)}
        <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div><dt className="text-[13px] text-muted">No. resi</dt><dd className="font-mono font-semibold">{s.tracking_no ?? <PlaceholderChip>[BELUM ADA]</PlaceholderChip>}</dd></div>
          <div><dt className="text-[13px] text-muted">Kurir</dt><dd className="font-bold">{s.courier_name ?? "—"}{s.courier_phone ? ` · ${maskPhone(s.courier_phone)}` : ""}</dd></div>
          <div><dt className="text-[13px] text-muted">Perkiraan tiba</dt><dd className="font-bold">{s.eta_text || "—"}</dd></div>
          <div><dt className="text-[13px] text-muted">Suhu saat jemput</dt><dd className="num font-semibold">{jemput ? jemput.text : "—"}</dd></div>
        </dl>
        <div className="mt-4 hidden flex-wrap gap-2.5 sm:flex">
          <Link href={`/pesanan/${no}/lacak`} className={btnPrimary}>Lacak pengiriman</Link>
          <a href={waHelp(no)} target="_blank" rel="noopener noreferrer" className={btnWa}>Chat admin</a>
        </div>
        {others.length ? <Info>{others.map((o) => `Kiriman ${o.seq} dari ${o.kitchen_name} dijemput ${o.pickup_at ? `pukul ${timeWIB(o.pickup_at)}` : o.slot_time ? `pukul ${o.slot_time}` : "sesuai jadwal admin"}.`).join(" ")}</Info> : null}
      </>);
    }
    case "sampai": {
      const auto = ships.map((s) => s.auto_complete_at).filter(Boolean).sort().at(-1);
      return box("border-[#bfe5cd] bg-[#f3fbf6]", <>
        {h("Pesanan sudah sampai. Cek dulu, ya")}
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[15px]">
          <li>Pastikan produk masih beku dan kemasan tidak bocor.</li>
          <li>Cocokkan jumlah barang dengan daftar di bawah.</li>
          <li>Ada masalah? Foto kemasan dan laporkan dalam 2×24 jam.</li>
        </ol>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <ConfirmReceivedButton orderNo={no} all label="Pesanan diterima, sesuai" className="h-11 rounded-[11px] px-5" />
          <Link href={`/pesanan/${no}/lapor`} className={cn(btnOutline, "border-line")}>Laporkan masalah</Link>
        </div>
        {auto ? <Info>Kalau tidak ada laporan, pesanan selesai otomatis pada {dayTime(auto)}.</Info> : null}
      </>);
    }
    case "selesai":
      return box("border-line bg-white", <>
        {h("Pesanan selesai. Terima kasih!")}
        <p className="mt-2 text-[15px]">Bagaimana rasanya? Ulasanmu membantu dapur UMKM berkembang.</p>
        <Link href="/akun/ulasan" aria-label="Beri bintang di halaman Ulasan saya" className="mt-3 flex gap-1 text-[28px] leading-none text-yellow">★★★★★</Link>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <BuyAgain orderNo={no} variant="primary" className="h-11 px-5" />
          <Link href="/akun/ulasan" className={cn(btnOutline, "border-line")}>Tulis ulasan</Link>
        </div>
        <Info>Struk dan log suhu tetap bisa dilihat di halaman ini.</Info>
      </>);
  }
  const auto = p.cancelled_reason === "Lewat batas transfer";
  return box("border-[#f3c9a8] bg-[#fffaf5]", <>
    {h(auto ? "Pesanan dibatalkan otomatis" : "Pesanan dibatalkan")}
    {auto ? (
      <>
        <p className="mt-2 text-[15px]">Transfer tidak diterima sampai {dayTime(p.pay_deadline)} WIB, jadi pesanan dibatalkan dan stok dikembalikan ke dapur. <b>Tidak ada dana yang terpotong.</b></p>
        <p className="mt-2 text-[15px]">Sudah telanjur transfer? Kirim buktinya ke admin. Dana dikembalikan ke rekeningmu dalam 1×24 jam kerja.</p>
      </>
    ) : (
      <p className="mt-2 text-[15px]">{p.cancelled_reason ? `Alasan: ${p.cancelled_reason}. ` : ""}{p.paid_at ? `Dana ${rupiah(p.total_transfer)} dikembalikan ke rekeningmu. Admin mengabari setelah transfer pengembalian dilakukan.` : "Tidak ada dana yang terpotong. Stok dikembalikan ke dapur."}</p>
    )}
    <div className="mt-4 flex flex-wrap gap-2.5">
      <BuyAgain orderNo={no} label="Pesan ulang" variant="primary" className="h-11 px-5" />
      <a href={waHelp(no)} target="_blank" rel="noopener noreferrer" className={btnWa}>Chat admin</a>
    </div>
    <Info>Pembatalan juga bisa dilakukan sendiri sebelum transfer.</Info>
  </>);
}

function Complaints({ d }: { d: D }) {
  const label = (c: D["complaints"][number]) => {
    if (c.status === "baru") return ["Menunggu tanggapan", "yellow"] as const;
    if (c.status === "ditolak") return ["Tidak disetujui", "neutral"] as const;
    if (c.status === "selesai") return [c.refund_amount ? `Refund ${rupiah(c.refund_amount)} selesai` : "Selesai", "success"] as const;
    if (c.decision === "kirim_ulang") return ["Dikirim ulang", "purple"] as const;
    return [c.refund_amount ? `Refund ${rupiah(c.refund_amount)} diproses` : "Diproses", "purple"] as const;
  };
  return (
    <section aria-labelledby="laporan-h" className="rounded-[18px] border border-line bg-white px-5 py-4">
      <h2 id="laporan-h" className="text-[17px] font-bold">Laporan masalah</h2>
      <ul className="mt-2 divide-y divide-line">
        {d.complaints.map((c) => {
          const [l, t] = label(c);
          return (
            <li key={c.complaint_no} className="flex flex-wrap items-center gap-2 py-2.5 text-[15px]">
              <span className="num text-[14px] font-semibold">{c.complaint_no}</span>
              <span className="text-muted">· Kiriman {c.seq} · {c.category}</span>
              <Chip tone={t} className="ml-auto">{l}</Chip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function maskPhone(p: string) {
  const l = "0" + p.replace(/^62/, "");
  return l.length >= 8 ? `${l.slice(0, 4)}-xxxx-${l.slice(-4)}` : l;
}

function Items({ d }: { d: D }) {
  return (
    <section aria-label="Barang per kiriman" className="rounded-[18px] border border-line bg-white px-5 py-4">
      {d.shipments.map((s, i) => (
        <div key={s.seq} className={cn(i > 0 && "mt-3 border-t border-line pt-4")}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold"><span className="label-mono mr-2 text-purple">Kiriman {s.seq}</span>{s.kitchen_name}</h3>
            <Chip tone="neutral" className="px-2.5 py-0.5">{shipmentChip(s, d.payment.display.key)}</Chip>
          </div>
          <ul className="mt-2 space-y-3">
            {s.items.map((it, j) => (
              <li key={j} className="flex items-center gap-3">
                <span className="relative size-[52px] shrink-0 overflow-hidden rounded-lg bg-line sm:size-[60px]">{it.image ? <Image src={it.image} alt="" fill sizes="60px" className="object-cover" /> : null}</span>
                <div className="min-w-0 flex-1"><p className="font-bold leading-snug">{it.name}</p><p className="text-[13px] text-muted">{it.qty} × {rupiah(it.unit_price)}{it.preorder_days ? <span className="font-semibold text-purple"> · pre-order ±{it.preorder_days} hari</span> : null}</p></div>
                <span className="font-bold">{rupiah(it.unit_price * it.qty)}</span>
              </li>
            ))}
          </ul>
          {s.production_status && s.production_status !== "selesai" && (s.status === "menunggu_jadwal" || s.status === "dikemas") ? (
            <p className="mt-3 rounded-xl bg-purple-soft px-3 py-2 text-[13px] text-purple-dark">
              <b>Pre-order {s.production_status === "diproduksi" ? "sedang diproduksi" : "menunggu produksi"}.</b>
              {s.produce_by ? ` Target selesai ${new Date(s.produce_by).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" })}, lalu dijadwalkan kirim.` : " Dikirim setelah produksi selesai."}
            </p>
          ) : null}
        </div>
      ))}
    </section>
  );
}

function PaymentCard({ d }: { d: D }) {
  const p = d.payment;
  const n = p.items.reduce((a, it) => a + it.qty, 0);
  return (
    <section aria-labelledby="rincian-h" className="rounded-[18px] border border-line bg-white px-5 py-4">
      <h2 id="rincian-h" className="text-[17px] font-bold">Rincian pembayaran</h2>
      <dl className="mt-2 space-y-1.5 border-b border-line pb-3 text-[14px]">
        <div className="flex justify-between"><dt className="text-muted">Subtotal ({n} barang)</dt><dd>{rupiah(p.subtotal)}</dd></div>
        {p.shipments.map((s) => <div key={s.seq} className="flex justify-between"><dt className="text-muted">Ongkir berpendingin · kiriman {s.seq}</dt><dd>{rupiah(s.fee)}</dd></div>)}
        {p.unique_code ? <div className="flex justify-between"><dt className="text-muted">Kode unik</dt><dd>Rp{p.unique_code}</dd></div> : null}
      </dl>
      <div className="flex items-baseline justify-between pt-3">
        <span className="font-bold">Total transfer</span>
        <span className={cn("font-heading text-[24px]", p.display.key === "batal" && "text-muted line-through")}>{rupiah(p.total_transfer)}</span>
      </div>
      <p className="mt-1 text-[13px] text-muted">Transfer bank ke rekening Frosmart</p>
    </section>
  );
}

function History({ d }: { d: D }) {
  const evs = [...d.payment.events].reverse();
  return (
    <section aria-labelledby="riwayat-h" className="rounded-[18px] border border-line bg-white px-5 py-4">
      <h2 id="riwayat-h" className="mb-3 text-[17px] font-bold">Riwayat status</h2>
      <DashedTimeline variant="history" items={evs.map((e, i) => ({
        time: shortDateTime(e.at),
        description: <span className={cn(i === 0 && ["kadaluarsa", "dibatalkan", "bukti_ditolak"].includes(e.type) && "text-warn")}>{e.message}</span>,
      }))} />
    </section>
  );
}

function Address({ d }: { d: D }) {
  const a = d.payment.address;
  return (
    <section aria-labelledby="alamat-h" className="rounded-[18px] border border-line bg-white px-5 py-4">
      <h2 id="alamat-h" className="text-[17px] font-bold">Alamat pengiriman</h2>
      <p className="mt-2 text-[15px]"><b>{a.recipient}</b> · {a.phone_masked}</p>
      <p className="text-[15px] leading-relaxed">{a.address}, {a.city} {a.postal_code}</p>
    </section>
  );
}

function Help({ orderNo }: { orderNo: string }) {
  return (
    <section className="rounded-[18px] bg-purple-dark p-5 text-white">
      <h2 className="text-[17px] font-bold">Butuh bantuan?</h2>
      <p className="mt-1.5 text-[15px] text-white/80">Admin aktif 08.00–20.00 WIB. Sebutkan nomor pesanan supaya cepat dibantu.</p>
      <a href={waHelp(orderNo)} target="_blank" rel="noopener noreferrer" className="mt-4 flex h-12 items-center justify-center rounded-[11px] bg-wa-dark text-[16px] font-bold">Chat 0838-7935-7540</a>
    </section>
  );
}

/** StatusPesanan--{bayar, verifikasi, ditolak, diterima, dikemas, dikirim, sampai, selesai, batal} (desktop & mobile). */
export function OrderDetailView({ d }: { d: D }) {
  const p = d.payment;
  const key = p.display.key;
  const [chip, , tone] = displayChip(p.display, key === "batal" && p.cancelled_reason === "Lewat batas transfer" ? "sistem" : undefined);
  const step = STEP[key] ?? 0;
  const mobileBar = key === "dikirim" ? (
    <div className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-[1fr_1.7fr] gap-3 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:hidden">
      <a href={waHelp(p.order_no)} target="_blank" rel="noopener noreferrer" className={cn(btnWa, "h-12")}>Chat admin</a>
      <Link href={`/pesanan/${p.order_no}/lacak`} className={cn(btnPrimary, "h-12")}>Lacak pengiriman</Link>
    </div>
  ) : null;
  return (
    <>
      <MobileBackHeader title="Detail pesanan" backHref="/pesanan"
        right={<a href={waHelp(p.order_no)} target="_blank" rel="noopener noreferrer" className="px-3 text-[15px] font-bold text-purple">Bantuan</a>} />
      <div className={cn("mx-auto max-w-[1280px] px-4 pt-4 sm:px-6 sm:pb-16 sm:pt-8 min-[1328px]:px-0", mobileBar ? "pb-28" : "pb-10")}>
        <nav aria-label="Lokasi" className="hidden text-[14px] text-muted sm:block"><Link href="/pesanan" className="font-bold text-purple">Pesanan saya</Link> / {p.order_no}</nav>
        <div className="flex flex-wrap items-center gap-3 sm:mt-2">
          <h1 className="num text-[16px] font-semibold sm:hidden">{p.order_no}</h1>
          <h1 className="font-heading hidden text-[40px] leading-none sm:block">{p.order_no}</h1>
          <Chip tone={tone}>{chip}</Chip>
          <p className="ml-auto hidden text-[14px] text-muted sm:block">Dibuat {dateTimeWIB(p.created_at)}</p>
        </div>

        <div className="mt-4 rounded-[18px] border border-line bg-white px-3 py-4 sm:mt-5 sm:px-6 sm:py-5">
          <StatusStepper current={step} allDone={key === "selesai"} stopped={key === "batal"} />
          <p className="mt-2 flex justify-between px-1 text-[13px] sm:hidden">
            <b>{["Pesanan dibuat", "Bukti dikirim", "Pembayaran diterima", "Dikemas dapur", "Dikirim", "Diterima", "Selesai"][Math.min(step, 6)]}</b>
            <span className="label-mono text-muted">Tahap {Math.min(step + 1, 7)}/7</span>
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 items-start gap-4 sm:mt-5 sm:gap-5 lg:grid-cols-[1fr_320px]">
          <div className="min-w-0 space-y-4 sm:space-y-5">
            <Now d={d} />
            {d.complaints.length ? <Complaints d={d} /> : null}
            <Items d={d} />
            <div className="lg:hidden"><PaymentCard d={d} /></div>
            <History d={d} />
            <div className="space-y-4 lg:hidden"><Address d={d} /><Help orderNo={p.order_no} /></div>
          </div>
          <aside className="hidden space-y-5 lg:block">
            <PaymentCard d={d} />
            <Address d={d} />
            <Help orderNo={p.order_no} />
          </aside>
        </div>
      </div>
      {mobileBar}
    </>
  );
}

