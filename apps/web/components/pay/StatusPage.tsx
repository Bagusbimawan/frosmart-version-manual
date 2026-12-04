import Image from "next/image";
import Link from "next/link";
import { AlertTriangle, Clock, FileText, Info } from "lucide-react";
import { Chip, cn, deadlineShortWIB, deadlineWIB, rupiah, timeWIB } from "@frosmart/ui";
import type { Payment } from "@/lib/types";
import { waTransferHelp } from "@/lib/wa";

function MobileTop({ orderNo }: { orderNo: string }) {
  return (
    <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between border-b border-line bg-white px-4 sm:hidden">
      <Link href="/" aria-label="Frosmart, ke beranda">
        <Image src="/brand/logo-full.png" alt="Frosmart" width={121} height={30} priority className="h-[30px] w-auto" />
      </Link>
      <span className="num text-[13px] font-semibold text-muted">{orderNo}</span>
    </header>
  );
}

function SafetyNote() {
  return (
    <p className="mt-5 flex items-center justify-center gap-2.5 px-6 text-center text-[13px] text-muted sm:justify-start sm:px-0 sm:text-[14px]">
      <Info size={16} aria-hidden className="hidden shrink-0 sm:block" />
      Kami tidak pernah meminta kode OTP, PIN, atau password bank.
    </p>
  );
}

const btn = "inline-flex h-12 items-center justify-center rounded-[11px] px-5 text-[16px] font-bold sm:h-[50px]";

type Step = { label: string; time?: string; state: "done" | "now" | "next" };

/** Bukti terkirim → dicek admin (Verifikasi--menunggu.jpg). */
function Waiting({ p }: { p: Payment }) {
  const proof = p.proof;
  const steps: Step[] = [
    { label: "Pesanan dibuat", time: timeWIB(p.created_at), state: "done" },
    { label: "Bukti dikirim", time: proof ? timeWIB(proof.created_at) : undefined, state: "done" },
    { label: "Dicek admin", state: "now" },
    { label: "Diteruskan ke dapur", state: "next" },
  ];
  return (
    <>
      <div className="flex items-start gap-5">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-2xl bg-purple-soft text-purple sm:size-16"><Clock size={28} /></span>
        <div className="hidden sm:block"><Head p={p} /></div>
      </div>
      <div className="mt-4 sm:hidden"><Head p={p} /></div>

      {/* Langkah: kolom (desktop), daftar (mobile) */}
      <ol className="mt-6 hidden grid-cols-4 gap-3 sm:grid">
        {steps.map((s) => (
          <li key={s.label} aria-current={s.state === "now" ? "step" : undefined}>
            <span aria-hidden className={cn("block h-0 border-t-[3px]", s.state === "done" ? "border-purple" : s.state === "now" ? "border-dashed border-purple" : "border-[#e4e1ea]")} />
            <p className={cn("num mt-3 text-[13px]", s.state === "next" ? "text-muted" : "text-purple")}>{s.state === "now" ? "sekarang" : s.state === "next" ? "berikutnya" : s.time}</p>
            <p className={cn("text-[15px] font-bold", s.state === "next" && "text-muted")}>{s.label}</p>
          </li>
        ))}
      </ol>
      <ol className="mt-4 space-y-3 sm:hidden">
        {steps.map((s) => (
          <li key={s.label} className="flex items-center gap-3" aria-current={s.state === "now" ? "step" : undefined}>
            <span aria-hidden className={cn("size-2.5 rounded-full", s.state === "done" ? "bg-purple" : s.state === "now" ? "border-2 border-purple" : "bg-[#e4e1ea]")} />
            <span className={cn("flex-1 text-[15px]", s.state === "done" && "font-bold", s.state === "now" && "font-bold text-purple", s.state === "next" && "text-muted")}>{s.label}</span>
            <span className={cn("num text-[13px]", s.state === "now" ? "text-purple" : "text-muted")}>{s.state === "now" ? "sekarang" : s.time ?? ""}</span>
          </li>
        ))}
      </ol>

      {proof ? (
        <div className="mt-6 flex items-center gap-4 rounded-2xl bg-bg p-3 sm:p-4">
          <a href={proof.url} target="_blank" rel="noopener noreferrer" aria-label="Buka bukti transfer"
            className="hidden h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-line bg-white sm:block">
            {proof.is_pdf || !proof.url ? <FileText size={24} aria-hidden className="m-auto mt-7 text-muted" /> : (
              // eslint-disable-next-line @next/next/no-img-element -- URL bertanda tangan berumur pendek
              <img src={proof.url} alt="" className="size-full object-cover object-top" />
            )}
          </a>
          <div className="min-w-0 flex-1">
            <p className="font-bold">{proof.file_name}</p>
            <p className="text-[14px] text-muted">
              {rupiah(proof.amount)}
              <span className="hidden sm:inline"> · dari {proof.sender_name} · dikirim {timeWIB(proof.created_at)}</span>
              <span className="sm:hidden"> · {timeWIB(proof.created_at)}</span>
            </p>
          </div>
          <Link href={`/bayar/${p.order_no}?ganti=1`} className="px-2 text-[15px] font-bold text-purple hover:underline">
            <span className="sm:hidden">Ganti</span><span className="hidden sm:inline">Ganti bukti</span>
          </Link>
        </div>
      ) : null}
    </>
  );
}

function Head({ p }: { p: Payment }) {
  return (
    <>
      <Chip tone="purple">Menunggu verifikasi</Chip>
      <h1 className="font-heading mt-2 text-[30px] leading-[1.1] sm:text-[36px]">Bukti transfermu sedang dicek.</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted sm:text-[16px]">
        <span className="hidden sm:inline">Tim Frosmart mencocokkan bukti dengan mutasi rekening. </span>
        Biasanya selesai kurang dari 1 jam di jam kerja ({p.verification_hours.replace(/\s*–\s*/, "–").replace(" WIB", " WIB")}). Stok pesananmu tetap kami tahan.
      </p>
    </>
  );
}

/** Bukti ditolak admin (Verifikasi--ditolak.jpg). Batas waktu tidak diperpanjang. */
function Rejected({ p }: { p: Payment }) {
  const note = p.proof?.reject_note || p.proof?.reject_reason || "Bukti belum bisa dicocokkan dengan mutasi rekening.";
  const head = (
    <>
      <Chip tone="warn">Bukti perlu diganti</Chip>
      <h1 className="font-heading mt-2 text-[30px] leading-[1.1] sm:text-[36px]">
        <span className="sm:hidden">Pembayaran belum bisa diverifikasi.</span>
        <span className="hidden sm:inline">Pembayaranmu belum bisa kami verifikasi.</span>
      </h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted sm:text-[16px]">
        <span className="hidden sm:inline">Tenang, pesananmu belum batal. Unggah bukti baru sebelum <b className="text-ink">{deadlineWIB(p.pay_deadline)}</b>.</span>
        <span className="sm:hidden">Pesananmu belum batal. Unggah bukti baru sebelum <b className="text-ink">{deadlineShortWIB(p.pay_deadline)}</b>.</span>
      </p>
    </>
  );
  return (
    <>
      <div className="flex items-start gap-5">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-2xl bg-warn-soft text-warn sm:size-16"><AlertTriangle size={26} /></span>
        <div className="hidden sm:block">{head}</div>
      </div>
      <div className="mt-4 sm:hidden">{head}</div>
      <div className="mt-5 rounded-2xl bg-warn-soft/70 px-4 py-4 sm:px-5">
        <p className="label-mono text-warn">Catatan dari admin</p>
        <p className="mt-1.5 text-[15px] leading-relaxed">{note}</p>
      </div>
    </>
  );
}

/** /bayar/[orderNo]/status — Verifikasi--menunggu / --ditolak. */
export function StatusPage({ p }: { p: Payment }) {
  const rejected = p.payment_status === "bukti_ditolak";
  return (
    <>
      <MobileTop orderNo={p.order_no} />
      <div className="mx-auto max-w-[880px] px-4 pb-12 pt-5 sm:px-6 sm:pt-12 min-[928px]:px-0">
        <p className="num mb-3 hidden text-[14px] font-semibold text-muted sm:block">{p.order_no}</p>
        <section className={cn("rounded-[20px] border bg-white p-5 sm:p-8", rejected ? "border-[#f1cfb4]" : "border-line")}>
          {rejected ? <Rejected p={p} /> : <Waiting p={p} />}
          <div className="mt-6 hidden gap-3 sm:flex">
            {rejected ? (
              <>
                <Link href={`/bayar/${p.order_no}`} className={cn(btn, "bg-purple text-white hover:bg-[#5b21b6]")}>Unggah bukti baru</Link>
                <a href={waTransferHelp(p.order_no)} target="_blank" rel="noopener noreferrer" className={cn(btn, "border border-line bg-white hover:bg-bg")}>Tanya via WhatsApp</a>
              </>
            ) : (
              <>
                <Link href={`/pesanan/${p.order_no}`} className={cn(btn, "bg-purple text-white hover:bg-[#5b21b6]")}>Lihat detail pesanan</Link>
                <Link href="/" className={cn(btn, "border border-line bg-white hover:bg-bg")}>Lanjut belanja</Link>
              </>
            )}
          </div>
        </section>
        <div className="mt-4 grid gap-3 sm:hidden">
          {rejected ? (
            <>
              <Link href={`/bayar/${p.order_no}`} className={cn(btn, "bg-purple text-white")}>Unggah bukti baru</Link>
              <a href={waTransferHelp(p.order_no)} target="_blank" rel="noopener noreferrer" className={cn(btn, "border border-line bg-white")}>Tanya via WhatsApp</a>
            </>
          ) : (
            <>
              <Link href={`/pesanan/${p.order_no}`} className={cn(btn, "bg-purple text-white")}>Lihat detail pesanan</Link>
              <Link href="/" className={cn(btn, "border border-line bg-white")}>Lanjut belanja</Link>
            </>
          )}
        </div>
        <SafetyNote />
      </div>
    </>
  );
}
