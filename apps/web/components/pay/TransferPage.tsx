"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { ArrowRight, Check, Clock, FileText, Upload, X } from "lucide-react";
import {
  Button, Chip, CopyButton, PlaceholderChip, UploadError, cn, deadlineShortWIB, deadlineWIB, inputClass, rupiah,
  splitUniqueDigits, useCountdown, useToast,
} from "@frosmart/ui";
import { MobileBackHeader } from "@/components/layout/Chrome";
import { api, ApiError } from "@/lib/api-client";
import { uploadFile, type Uploaded } from "@/lib/upload";
import { waTransferHelp } from "@/lib/wa";
import type { Payment } from "@/lib/types";

/** Bank pengirim (pilihan pembeli). Rekening tujuan Frosmart tetap dari API. */
export const SENDER_BANKS = ["BCA", "Mandiri", "BNI", "BRI", "BSI", "CIMB Niaga", "Permata", "Danamon", "BTN", "Bank Jago", "SeaBank", "Bank lain"];

const digits = (s: string) => s.replace(/\D/g, "");
const dotted = (n: number | string) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");


export function PayStatusChip({ status }: { status: Payment["payment_status"] }) {
  if (status === "bukti_ditolak") return <Chip tone="warn">Bukti perlu diganti</Chip>;
  if (status === "menunggu_verifikasi") return <Chip tone="purple">Menunggu verifikasi</Chip>;
  return <Chip className="bg-yellow text-ink sm:bg-yellow-soft sm:text-yellow-ink">Menunggu pembayaran</Chip>;
}

function CountdownText({ deadline, className }: { deadline: string; className?: string }) {
  const { h, m, s, expired } = useCountdown(deadline);
  const p = (n: number) => n.toString().padStart(2, "0");
  return (
    <span role="timer" suppressHydrationWarning aria-label={expired ? "Waktu habis" : `Sisa ${h} jam ${m} menit`} className={cn("num font-semibold text-yellow", className)}>
      {/* Detik berbeda antara render server dan browser: wajar untuk hitung mundur. */}
      <span className="hidden sm:inline" suppressHydrationWarning>{expired ? "00 : 00 : 00" : `${p(h)} : ${p(m)} : ${p(s)}`}</span>
      <span className="sm:hidden" suppressHydrationWarning>{expired ? "00:00:00" : `${p(h)}:${p(m)}:${p(s)}`}</span>
    </span>
  );
}

function AmountCard({ p }: { p: Payment }) {
  const [head, tail] = splitUniqueDigits(p.total_transfer);
  const hasCode = p.unique_code > 0;
  const code = String(p.unique_code).padStart(3, "0");
  const raw = String(p.total_transfer);
  return (
    <section aria-label="Nominal transfer" className="rounded-[18px] bg-purple-dark p-4 text-white sm:px-6 sm:py-6">
      <div className="mb-2 flex items-center justify-between gap-2 sm:hidden">
        <span className="num text-[13px] text-white/75">{p.order_no}</span>
        <PayStatusChip status={p.payment_status} />
      </div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[14px] text-white/75">{hasCode ? "Transfer tepat sampai 3 digit terakhir" : "Transfer tepat sesuai nominal"}</p>
          <p className="font-heading mt-1 text-[38px] leading-none sm:text-[44px]" aria-label={`${rupiah(p.total_transfer)}`}>
            {hasCode ? <>{head}<span className="text-yellow">{tail}</span></> : rupiah(p.total_transfer)}
          </p>
          {hasCode ? (
            <p className="mt-2 hidden text-[14px] text-white/80 sm:block">Termasuk kode unik <b className="text-yellow">{code}</b> supaya transfermu cepat dikenali.</p>
          ) : null}
        </div>
        <span className="hidden sm:block"><CopyButton value={raw} label="Salin nominal" tone="dark" className="h-12 rounded-[11px] px-5 text-[15px]" /></span>
        <span className="sm:hidden"><CopyButton value={raw} label="Salin nominal" compact tone="dark" className="size-[42px] justify-center rounded-[11px]" /></span>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/15 pt-3 sm:mt-6 sm:pt-5">
        <p className="flex items-center gap-2.5 text-[14px] sm:text-[15px]">
          <Clock size={18} aria-hidden className="hidden text-yellow sm:block" />
          <span className="hidden sm:inline">Bayar sebelum <b>{deadlineWIB(p.pay_deadline)}</b></span>
          <span className="sm:hidden">Batas: <b>{deadlineShortWIB(p.pay_deadline)}</b></span>
        </p>
        <CountdownText deadline={p.pay_deadline} className="text-[15px] sm:text-[17px]" />
      </div>
    </section>
  );
}

/** Kartu rekening tujuan. Pilihan (opsional) dikirim bersama bukti untuk memudahkan admin mencocokkan mutasi. */
function BankCards({ banks, value, onChange }: { banks: Payment["banks"]; value: number | null; onChange: (id: number) => void }) {
  return (
    <section aria-labelledby="rek-h" className="rounded-[18px] border border-line bg-white p-4 sm:px-6 sm:py-5">
      <h2 id="rek-h" className="font-bold sm:text-[17px]"><span className="sm:hidden">Rekening tujuan</span><span className="hidden sm:inline">Pilih salah satu rekening tujuan</span></h2>
      <p className="hidden text-[14px] text-muted sm:block">Hanya ke rekening atas nama Frosmart di bawah ini. Kami tidak pernah meminta transfer ke rekening pribadi.</p>
      {banks.length === 0 ? (
        <p role="alert" className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn">Rekening tujuan belum tersedia. Hubungi WhatsApp Frosmart sebelum transfer.</p>
      ) : (
        <ul className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-labelledby="rek-h">
          {banks.map((b) => (
            <li key={b.id} className={cn("relative rounded-2xl border p-3.5 sm:px-4 sm:py-4", value === b.id ? "border-2 border-purple p-[13px] sm:px-[15px] sm:py-[15px]" : "border-line")}>
              <label className="absolute inset-0 cursor-pointer rounded-2xl">
                <input type="radio" name="rekening-tujuan" checked={value === b.id} onChange={() => onChange(b.id)} className="sr-only peer" />
                <span className="sr-only">Saya transfer ke {b.bank} {b.account_no}</span>
                <span aria-hidden className="absolute inset-0 rounded-2xl peer-focus-visible:outline-2 peer-focus-visible:outline-purple" />
              </label>
              {b.bank.startsWith("[") ? <PlaceholderChip className="px-2.5 py-1">{b.bank}</PlaceholderChip> : <p className="font-bold">{b.bank}</p>}
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className={cn("break-all font-mono text-[18px] font-semibold tracking-wide sm:text-[21px]", b.account_no.startsWith("[") && "text-ink")}>{b.account_no}</span>
                <CopyButton value={b.account_no} label="Salin nomor rekening" compact className="relative z-10 size-9 shrink-0 justify-center rounded-[10px]" />
              </div>
              <p className="mt-1.5 text-[14px] text-muted">a.n. {b.account_name}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OrderSummary({ p }: { p: Payment }) {
  return (
    <section aria-labelledby="sum-h" className="rounded-[18px] border border-line bg-white p-5">
      <h2 id="sum-h" className="text-[17px] font-bold">Pesananmu</h2>
      <ul className="mt-3 space-y-3">
        {p.items.map((it, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="relative size-12 shrink-0 overflow-hidden rounded-[10px] bg-line">{it.image ? <Image src={it.image} alt="" fill sizes="48px" className="object-cover" /> : null}</span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-bold">{it.name}</p>
              <p className="text-[14px] text-muted">{it.qty} × {rupiah(it.unit_price)}</p>
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-2 border-t border-line pt-3 text-[15px]">
        <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{rupiah(p.subtotal)}</dd></div>
        {p.shipments.map((s) => (
          <div key={s.seq} className="flex justify-between"><dt className="text-muted">Ongkir berpendingin · kiriman {s.seq}</dt><dd>{rupiah(s.fee)}</dd></div>
        ))}
        {p.unique_code > 0 ? <div className="flex justify-between"><dt className="text-muted">Kode unik</dt><dd>Rp{p.unique_code}</dd></div> : null}
      </dl>
      <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
        <span className="font-bold">Total transfer</span>
        <span className="font-heading text-[26px]">{rupiah(p.total_transfer)}</span>
      </div>
    </section>
  );
}

function Faq({ p }: { p: Payment }) {
  const code = `Rp${p.unique_code}`;
  const items: [string, string][] = [
    ...(p.unique_code > 0 ? [[`Kenapa ada kode unik ${code}?`, "Supaya transfermu mudah dikenali di mutasi rekening. Transfer tepat sampai 3 digit terakhir."] as [string, string]] : []),
    ["Terlanjur transfer nominal bulat?", "Tetap unggah buktinya. Kalau kurang dari tagihan, admin akan meminta kamu mentransfer kekurangannya ke rekening yang sama."],
    ["Transfer beda bank kena biaya?", "Biaya transfer antarbank mengikuti bank pengirim. Pastikan nominal yang masuk tetap sama dengan total transfer."],
    ["Berapa lama dicek?", `Biasanya kurang dari 1 jam di jam kerja (${p.verification_hours}). Di luar jam itu, bukti dicek keesokan paginya.`],
    ["Lewat batas waktu?", "Pesanan batal otomatis dan stok dikembalikan. Kalau kamu sudah transfer tapi belum sempat unggah bukti, chat WhatsApp Frosmart dengan nomor pesanan."],
  ];
  return (
    <section aria-labelledby="faq-h" className="rounded-[18px] border border-line bg-white p-5">
      <h2 id="faq-h" className="text-[17px] font-bold">Pertanyaan soal transfer</h2>
      <div className="mt-2 divide-y divide-line border-t border-line">
        {items.map(([q, a], i) => (
          <details key={q} open={i === 0} className="group py-3">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-[15px] font-bold [&::-webkit-details-marker]:hidden">
              <span aria-hidden className="text-[11px] transition-transform group-open:rotate-90">▶</span>{q}
            </summary>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function ProofPreview({ up, onRemove }: { up: Uploaded & { pdf: boolean }; onRemove: () => void }) {
  return (
    <div className="relative h-[150px] w-[128px] shrink-0 sm:h-[188px] sm:w-[150px]">
      <div className="size-full overflow-hidden rounded-xl border border-line bg-white shadow-[0_10px_24px_-14px_rgb(28_26_39/0.45)]">
        {up.pdf ? (
          <div className="grid size-full place-items-center text-muted"><FileText size={36} aria-hidden /><span className="sr-only">PDF</span></div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- pratinjau lokal (blob:)
          <img src={up.previewUrl} alt={`Pratinjau ${up.name}`} className="size-full object-cover object-top" />
        )}
      </div>
      <span aria-hidden className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-success text-white"><Check size={14} strokeWidth={3} /></span>
      <button type="button" onClick={onRemove} aria-label={`Hapus ${up.name}`} className="absolute -bottom-2 -right-2 grid size-6 place-items-center rounded-full border border-line bg-white text-muted hover:text-danger">
        <X size={13} />
      </button>
    </div>
  );
}

function Guide() {
  const ok = ["Tangkapan layar m-banking atau foto struk ATM", "Nominal, tanggal, dan rekening tujuan terlihat", "Format JPG, PNG, atau PDF, maks. 5 MB"];
  return (
    <div className="mt-5 hidden rounded-xl bg-bg px-4 py-4 sm:block">
      <p className="label-mono text-purple">Bukti yang mudah dicek</p>
      <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-2 text-[14px] sm:grid-cols-3">
        {ok.map((t) => <li key={t} className="flex gap-2"><Check size={15} aria-hidden className="mt-0.5 shrink-0 text-success" />{t}</li>)}
        <li className="flex gap-2"><X size={15} aria-hidden className="mt-0.5 shrink-0 text-warn" />Foto buram, terpotong, atau hasil edit</li>
      </ul>
    </div>
  );
}

/** Transfer.jpg / Transfer-M.jpg */
export function TransferPage({ p, defaultName, replacing }: { p: Payment; defaultName: string; replacing: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const { expired } = useCountdown(p.pay_deadline);
  const [up, setUp] = useState<(Uploaded & { pdf: boolean }) | null>(null);
  const [uploading, setUploading] = useState(false);
  const [upErr, setUpErr] = useState<{ name: string; reason: string } | null>(null);
  const [drag, setDrag] = useState(false);
  const [bank, setBank] = useState("");
  const [dest, setDest] = useState<number | null>(p.banks.length === 1 ? p.banks[0]!.id : null);
  const [name, setName] = useState(defaultName);
  const [amount, setAmount] = useState(dotted(p.total_transfer));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const lockedByDeadline = expired && !replacing;

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setUpErr(null);
    setErrors((e) => ({ ...e, upload_id: "" }));
    setUploading(true);
    try {
      const u = await uploadFile(f, "payment_proof", { pdf: true });
      setUp({ ...u, pdf: f.type === "application/pdf" });
    } catch (e) {
      setUpErr({ name: f.name, reason: e instanceof ApiError ? e.message.replace(`${f.name}: `, "") : "Unggahan gagal." });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!up) e.upload_id = "Pilih file bukti transfer.";
    if (!bank) e.sender_bank = "Pilih bank pengirim.";
    if (name.trim().length < 2) e.sender_name = "Tulis nama pemilik rekening pengirim.";
    const n = Number(digits(amount));
    if (!n) e.amount = "Tulis nominal yang kamu transfer.";
    setErrors(e);
    if (Object.values(e).some(Boolean)) {
      document.getElementById(`${id}-${Object.keys(e)[0]}`)?.focus();
      return;
    }
    setSending(true);
    try {
      await api(`/orders/${p.order_no}/payment-proofs`, { method: "POST", body: { upload_id: up!.upload_id, sender_bank: bank, sender_name: name.trim(), amount: n, ...(dest ? { dest_bank_account_id: dest } : {}) } });
      router.push(`/bayar/${p.order_no}/status`);
      router.refresh();
    } catch (err) {
      setSending(false);
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else toast({ tone: "error", title: "Bukti belum terkirim", description: err instanceof ApiError ? err.message : "Periksa koneksi lalu coba lagi.", action: { label: "Coba lagi", onClick: () => void submit() } });
    }
  };

  const amountN = Number(digits(amount));
  const amountDiff = amountN > 0 && amountN !== p.total_transfer;
  const fe = (k: string) => ({ id: `${id}-${k}`, "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `${id}-${k}-e` : undefined });
  const Err = ({ k }: { k: string }) => (errors[k] ? <p id={`${id}-${k}-e`} className="mt-1.5 text-sm text-danger">{errors[k]}</p> : null);
  const rejected = p.payment_status === "bukti_ditolak" ? p.proof : null;

  return (
    <>
      <MobileBackHeader title="Pembayaran" backHref={replacing ? `/bayar/${p.order_no}/status` : "/"} right={<span className="num px-3 text-sm text-muted">3/4</span>} />
      <div className="mx-auto max-w-[1280px] px-4 pb-32 pt-4 sm:px-6 sm:pb-16 sm:pt-8 min-[1328px]:px-0">
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-[1fr_340px] xl:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-4 sm:space-y-5">
            <div className="hidden items-center gap-3 sm:flex">
              <span className="num text-[14px] font-semibold text-muted">{p.order_no}</span>
              <PayStatusChip status={p.payment_status} />
            </div>
            <h1 className="font-heading hidden text-[38px] leading-tight sm:block">Transfer, lalu unggah buktinya di sini.</h1>
            <h1 className="sr-only sm:hidden">Pembayaran {p.order_no}</h1>

            {lockedByDeadline ? (
              <div role="alert" className="rounded-2xl border border-[#f3c9a8] bg-warn-soft px-5 py-4 text-warn">
                <p className="font-bold">Batas transfer sudah lewat.</p>
                <p className="text-[15px]">Pesanan akan dibatalkan otomatis dan stok dikembalikan. Kalau kamu sudah transfer, chat WhatsApp Frosmart dengan nomor pesanan.</p>
              </div>
            ) : null}

            <AmountCard p={p} />
            <BankCards banks={p.banks} value={dest} onChange={setDest} />

            <section aria-labelledby="up-h" className="rounded-[18px] border border-line bg-white p-4 sm:px-6 sm:py-5">
              <h2 id="up-h" className="font-bold sm:text-[17px]">{replacing ? "Ganti bukti transfer" : "Unggah bukti transfer"}</h2>
              <p className="text-[14px] text-muted">
                <span className="sm:hidden">Nominal, tanggal, dan rekening tujuan harus terlihat.</span>
                <span className="hidden sm:inline">Screenshot m-banking atau foto struk ATM. Pastikan nominal, tanggal, dan rekening tujuan terlihat.</span>
              </p>
              {rejected ? (
                <div className="mt-3 rounded-xl bg-warn-soft px-4 py-3 text-[14px] text-warn">
                  <p className="label-mono">Catatan dari admin</p>
                  <p className="mt-1 text-ink">{rejected.reject_note || rejected.reject_reason || "Bukti sebelumnya belum bisa diverifikasi."}</p>
                </div>
              ) : replacing ? (
                <p className="mt-3 rounded-xl bg-purple-soft px-4 py-3 text-[14px] text-purple-dark">Bukti baru menggantikan bukti yang sedang dicek admin.</p>
              ) : null}

              <input ref={fileRef} id={`${id}-upload_id`} type="file" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" className="sr-only"
                aria-describedby={errors.upload_id ? `${id}-upload_id-e` : undefined} onChange={(e) => pick(e.target.files?.[0])} disabled={lockedByDeadline} />
              <div className="mt-4 flex gap-4">
                {up ? <div className="hidden sm:block"><ProofPreview up={up} onRemove={() => setUp(null)} /></div> : null}
                <label htmlFor={`${id}-upload_id`}
                  onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                  onDrop={(e) => { e.preventDefault(); setDrag(false); void pick(e.dataTransfer.files[0]); }}
                  className={cn("flex min-h-[86px] flex-1 cursor-pointer items-center gap-3 rounded-xl border-[1.5px] border-dashed px-3 py-3 sm:min-h-[188px] sm:flex-col sm:justify-center sm:gap-1 sm:text-center",
                    drag ? "border-purple bg-purple-soft" : errors.upload_id ? "border-danger bg-danger-soft/40" : "border-[#c9c4d2] bg-bg", lockedByDeadline && "pointer-events-none opacity-60")}>
                  {up ? (
                    <span className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-line bg-white sm:hidden">
                      {up.pdf ? <FileText size={26} aria-hidden className="m-auto mt-4 text-muted" /> : (
                        // eslint-disable-next-line @next/next/no-img-element -- pratinjau lokal (blob:)
                        <img src={up.previewUrl} alt="" className="size-full object-cover object-top" />
                      )}
                    </span>
                  ) : (
                    <Upload size={22} aria-hidden className="shrink-0 text-purple sm:mb-2" />
                  )}
                  <span>
                    <span className="block font-bold sm:text-[16px]">
                      {uploading ? "Mengunggah…" : up ? <><span className="sm:hidden">{up.name}</span><span className="hidden sm:inline">{up.name} terpilih</span></> : "Pilih file bukti transfer"}
                    </span>
                    <span className="block text-[13px] text-muted sm:text-[14px]">
                      {up ? <><span className="sm:hidden">Ketuk untuk ganti · maks. 5 MB</span><span className="hidden sm:inline">Ganti file · JPG/PNG/PDF, maks. 5 MB</span></> : "JPG/PNG/PDF, maks. 5 MB"}
                    </span>
                  </span>
                </label>
              </div>
              <Err k="upload_id" />
              {upErr ? <div className="mt-3"><UploadError fileName={upErr.name} reason={upErr.reason} hint="Gunakan JPG/PNG/PDF. Kamera HP: pilih “Paling kompatibel”." onPickAgain={() => fileRef.current?.click()} /></div> : null}

              <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor={`${id}-sender_bank`} className="mb-1.5 block text-[15px] font-bold">Bank pengirim</label>
                  <select {...fe("sender_bank")} value={bank} onChange={(e) => setBank(e.target.value)} className={cn(inputClass, "h-12")}>
                    <option value="">Pilih bank</option>
                    {SENDER_BANKS.map((b) => <option key={b}>{b}</option>)}
                  </select>
                  <Err k="sender_bank" />
                </div>
                <div>
                  <label htmlFor={`${id}-sender_name`} className="mb-1.5 block text-[15px] font-bold">Nama pemilik rekening pengirim</label>
                  <input {...fe("sender_name")} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className={cn(inputClass, "h-12")} />
                  <Err k="sender_name" />
                </div>
                <div>
                  <label htmlFor={`${id}-amount`} className="mb-1.5 block text-[15px] font-bold">Nominal yang ditransfer</label>
                  <input {...fe("amount")} value={amount} inputMode="numeric" onChange={(e) => setAmount(dotted(digits(e.target.value).slice(0, 10)))} className={cn(inputClass, "num h-12")} />
                  <Err k="amount" />
                </div>
              </div>
              {amountDiff ? (
                <p className="mt-3 text-[14px] text-warn">Nominal berbeda dari tagihan {rupiah(p.total_transfer)}. Tetap kirim kalau memang itu yang kamu transfer, admin akan mengecek.</p>
              ) : null}

              <div className="mt-5 hidden items-center gap-4 sm:flex">
                <Button size="lg" className="h-[52px] rounded-xl px-6" loading={sending} disabled={uploading || lockedByDeadline} onClick={submit}>
                  Kirim bukti transfer <ArrowRight size={18} aria-hidden />
                </Button>
                <p className="text-[14px] text-muted">Setelah dikirim, admin memverifikasi dan kamu dapat kabar di halaman pesanan.</p>
              </div>
              <Guide />
            </section>

            <a href={waTransferHelp(p.order_no)} target="_blank" rel="noopener noreferrer"
              className="flex h-12 items-center justify-center rounded-[14px] border border-line bg-white font-bold sm:hidden">
              Kendala transfer? Chat WhatsApp
            </a>
          </div>

          <aside className="hidden space-y-5 lg:block">
            <OrderSummary p={p} />
            <Faq p={p} />
            <section className="rounded-[18px] border border-line bg-white p-5">
              <h2 className="font-bold">Ada kendala transfer?</h2>
              <p className="text-[15px] text-muted">Chat tim Frosmart, sertakan nomor pesanan.</p>
              <a href={waTransferHelp(p.order_no)} target="_blank" rel="noopener noreferrer"
                className="mt-3 flex h-12 items-center justify-center rounded-[11px] bg-wa-dark font-bold text-white hover:brightness-95">
                WhatsApp 0838-7935-7540
              </a>
            </section>
          </aside>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:hidden">
        <Button block size="lg" className="h-[52px] rounded-xl" loading={sending} disabled={uploading || lockedByDeadline} onClick={submit}>Kirim bukti transfer</Button>
      </div>
    </>
  );
}

