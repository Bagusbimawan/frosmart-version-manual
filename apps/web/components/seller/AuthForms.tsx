"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button, cn, inputClass, FROSMART_WA, phoneDisplay, waLink } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { InfoBox } from "@/components/auth/AuthShell";

/** Kerangka halaman masuk / ganti sandi penjual (tanpa menu belanja). */
export function SellerAuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-14 max-w-[1120px] items-center gap-2 px-4 sm:h-[68px] sm:px-6">
          <Link href="/" aria-label="Frosmart, ke beranda belanja"><Image src="/brand/logo-full.png" alt="Frosmart" width={129} height={32} priority className="h-7 w-auto sm:h-8" /></Link>
          <span className="rounded-full bg-purple-soft px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-purple">Penjual</span>
        </div>
      </header>
      <main id="konten" className="flex justify-center px-[18px] py-8 sm:py-14">
        <div className="w-full max-w-[420px]">
          <h1 className="font-heading text-[30px] leading-tight sm:text-[34px]">{title}</h1>
          <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p>
          <div className="mt-6 rounded-[18px] border border-line bg-white p-5 sm:p-6">{children}</div>
        </div>
      </main>
    </div>
  );
}

function Pw({ id, label, value, onChange, error, autoComplete, describedBy }: {
  id: string; label: string; value: string; onChange: (v: string) => void; error?: string; autoComplete: string; describedBy?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">{label}</label>
      <div className="relative">
        <input id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete}
          aria-invalid={!!error} aria-describedby={[error ? `${id}-e` : "", describedBy ?? ""].join(" ").trim() || undefined} className={cn(inputClass, "h-12 pr-12")} />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center text-muted hover:text-ink">
          {show ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </div>
      {error ? <p id={`${id}-e`} className="mt-1.5 text-sm text-danger">{error}</p> : null}
    </div>
  );
}

function safeNext(n: string | null) {
  return n && n.startsWith("/penjual") && !n.startsWith("//") ? n : "/penjual";
}

export function SellerLoginForm({ next }: { next: string | null }) {
  const id = useId();
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setError("Isi nomor WhatsApp/email dan kata sandi.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await api<{ must_change_password: boolean }>("/kitchen/auth/login", { method: "POST", body: { identifier, password } });
      router.replace(r.must_change_password ? "/penjual/ganti-sandi" : safeNext(next));
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Gagal masuk. Coba lagi.");
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {error ? <InfoBox tone="danger">{error}</InfoBox> : null}
      <div>
        <label htmlFor={`${id}-u`} className="mb-1.5 block text-sm font-bold">Nomor WhatsApp atau email</label>
        <input id={`${id}-u`} value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" inputMode="email"
          placeholder="0812… atau nama@email.com" className={cn(inputClass, "h-12")} />
      </div>
      <Pw id={`${id}-p`} label="Kata sandi" value={password} onChange={setPassword} autoComplete="current-password" />
      <Button type="submit" block size="lg" className="h-[52px] rounded-xl" loading={busy}>Masuk</Button>
      <p className="text-center text-sm text-muted">
        Lupa sandi atau belum punya akun? Minta admin Frosmart lewat{" "}
        <a href={waLink(FROSMART_WA, "Halo Frosmart, saya penjual dan butuh bantuan akun portal penjual.")} target="_blank" rel="noopener noreferrer" className="font-bold text-purple hover:underline">
          WhatsApp {phoneDisplay(FROSMART_WA)}
        </a>.
      </p>
      <p className="text-center text-sm text-muted">Belum jadi mitra? <Link href="/mitra" className="font-bold text-purple hover:underline">Daftar jadi mitra penjual</Link></p>
    </form>
  );
}

/** Ganti kata sandi. first = setelah login dengan sandi sementara. */
export function SellerPasswordForm({ first, onDone }: { first?: boolean; onDone?: () => void }) {
  const id = useId();
  const router = useRouter();
  const [v, setV] = useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if (!v.current) fe.current = first ? "Isi sandi sementara dari admin." : "Isi kata sandi lama.";
    if (v.next.length < 8) fe.new = "Kata sandi baru minimal 8 karakter.";
    if (v.confirm !== v.next) fe.confirm = "Konfirmasi kata sandi tidak sama.";
    setErrors(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      await api("/kitchen/auth/password", { method: "POST", body: { current: v.current, new: v.next } });
      setV({ current: "", next: "", confirm: "" });
      if (first) {
        router.replace("/penjual");
        router.refresh();
        return;
      }
      setDone(true);
      onDone?.();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else setErrors({ form: err instanceof ApiError ? err.message : "Gagal menyimpan. Coba lagi." });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {errors.form ? <InfoBox tone="danger">{errors.form}</InfoBox> : null}
      {done ? <InfoBox tone="success">Kata sandi sudah diganti.</InfoBox> : null}
      <Pw id={`${id}-c`} label={first ? "Sandi sementara dari admin" : "Kata sandi lama"} value={v.current} onChange={(current) => setV({ ...v, current })}
        error={errors.current} autoComplete="current-password" />
      <Pw id={`${id}-n`} label="Kata sandi baru" value={v.next} onChange={(next) => setV({ ...v, next })} error={errors.new} autoComplete="new-password" describedBy={`${id}-h`} />
      {!errors.new ? <p id={`${id}-h`} className="-mt-2 text-xs text-muted">Minimal 8 karakter. Jangan bagikan ke siapa pun, termasuk tim Frosmart.</p> : null}
      <Pw id={`${id}-k`} label="Ulangi kata sandi baru" value={v.confirm} onChange={(confirm) => setV({ ...v, confirm })}
        error={v.confirm && v.confirm === v.next ? undefined : errors.confirm} autoComplete="new-password" />
      <Button type="submit" block={first} size={first ? "lg" : "md"} className={first ? "h-[52px] rounded-xl" : undefined} loading={busy}>
        {first ? "Simpan & masuk portal" : "Simpan kata sandi"}
      </Button>
    </form>
  );
}

export function SellerLogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant="outline" loading={busy} onClick={async () => {
      setBusy(true);
      await api("/kitchen/auth/logout", { method: "POST" }).catch(() => undefined);
      router.replace("/penjual/masuk");
      router.refresh();
    }}>Keluar</Button>
  );
}
