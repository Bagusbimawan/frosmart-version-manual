"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { z } from "zod";
import { Button, Segmented, cn, inputClass, phoneDisplay, FROSMART_WA, waLink } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { mergeGuestCart } from "@/lib/cart";
import { InfoBox } from "./AuthShell";

function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export function AuthTabs({ active, next }: { active: "masuk" | "daftar"; next: string | null }) {
  const router = useRouter();
  const q = next ? `?next=${encodeURIComponent(next)}` : "";
  return (
    <Segmented
      label="Masuk atau daftar"
      className="mb-5 flex w-full"
      value={active}
      onChange={(v) => router.push(`/${v}${q}`)}
      options={[{ value: "masuk", label: "Masuk" }, { value: "daftar", label: "Daftar" }]}
    />
  );
}

function FieldError({ id, msg }: { id: string; msg?: string }) {
  return msg ? <p id={id} className="mt-1.5 text-sm text-danger">{msg}</p> : null;
}

function PasswordInput({ id, value, onChange, placeholder, invalid, describedBy, autoComplete }: {
  id: string; value: string; onChange: (v: string) => void; placeholder?: string; invalid?: boolean; describedBy?: string; autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        autoComplete={autoComplete} aria-invalid={invalid} aria-describedby={describedBy} className={cn(inputClass, "h-12 pr-16")} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-purple">{show ? "Sembunyikan" : "Lihat"}</button>
    </div>
  );
}

/** Kolom "Ulangi kata sandi" dengan tanda cocok/tidak cocok saat mengetik. */
function ConfirmField({ id, value, onChange, password, error, label = "Ulangi kata sandi" }: {
  id: string; value: string; onChange: (v: string) => void; password: string; error?: string; label?: string;
}) {
  const mismatch = value.length > 0 && password.length > 0 && !password.startsWith(value) && value !== password;
  const match = value.length > 0 && value === password;
  const msg = match ? undefined : (error ?? (mismatch ? "Kata sandi tidak sama." : undefined));
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-bold">{label}</label>
      <PasswordInput id={id} value={value} onChange={onChange} placeholder="Ketik ulang kata sandi" autoComplete="new-password"
        invalid={!!msg} describedBy={`${id}-e`} />
      {msg ? <FieldError id={`${id}-e`} msg={msg} /> : match ? <p id={`${id}-e`} className="mt-1.5 text-sm text-success">Kata sandi cocok.</p> : null}
    </div>
  );
}

/* ---------- Masuk ---------- */
const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Isi nomor WhatsApp atau email."),
  password: z.string().min(1, "Isi kata sandi."),
});

export function LoginForm({ next }: { next: string | null }) {
  const router = useRouter();
  const id = useId();
  const [v, setV] = useState({ identifier: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const checkout = safeNext(next).startsWith("/checkout");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const r = loginSchema.safeParse(v);
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      await api("/auth/login", { method: "POST", body: r.data });
      // Keranjang tamu digabung ke keranjang akun; kalau gagal, CartSync mencoba lagi.
      await mergeGuestCart().catch(() => undefined);
      router.replace(safeNext(next));
      router.refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Gagal masuk. Coba lagi.");
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {checkout ? <InfoBox>Masuk dulu untuk lanjut checkout. Isi keranjangmu tetap tersimpan.</InfoBox> : null}
      {formError ? <InfoBox tone="danger">{formError}</InfoBox> : null}
      <div>
        <label htmlFor={`${id}-u`} className="mb-1.5 block text-sm font-bold">Nomor WhatsApp atau email</label>
        <input id={`${id}-u`} value={v.identifier} onChange={(e) => setV({ ...v, identifier: e.target.value })} autoComplete="username"
          inputMode="email" placeholder="0812… atau nama@email.com" aria-invalid={!!errors.identifier} aria-describedby={`${id}-ue`} className={cn(inputClass, "h-12")} />
        <FieldError id={`${id}-ue`} msg={errors.identifier} />
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor={`${id}-p`} className="text-sm font-bold">Kata sandi</label>
          <Link href="/lupa-sandi" className="text-sm font-bold text-purple hover:underline">Lupa kata sandi?</Link>
        </div>
        <PasswordInput id={`${id}-p`} value={v.password} onChange={(password) => setV({ ...v, password })} autoComplete="current-password"
          invalid={!!errors.password} describedBy={`${id}-pe`} />
        <FieldError id={`${id}-pe`} msg={errors.password} />
      </div>
      <Button type="submit" block size="lg" className="h-[52px] rounded-xl" loading={loading}>{checkout ? "Masuk & lanjut checkout" : "Masuk"}</Button>
      <p className="text-center text-[15px] text-muted">
        Belum punya akun? <Link href={`/daftar${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-bold text-purple hover:underline">Daftar gratis</Link>
      </p>
    </form>
  );
}

/* ---------- Daftar ---------- */
const registerSchema = z.object({
  name: z.string().trim().min(2, "Tulis nama lengkap (2–80 huruf).").max(80, "Tulis nama lengkap (2–80 huruf)."),
  phone: z.string().trim().regex(/^(\+?62|0)?8[0-9\s-]{7,14}$/, "Nomor WhatsApp tidak valid. Contoh: 812 3456 7890."),
  email: z.union([z.literal(""), z.email("Format email tidak valid.")]),
  password: z.string().min(8, "Kata sandi minimal 8 karakter."),
  confirm: z.string().min(1, "Ulangi kata sandi."),
  agree: z.literal(true, { error: "Centang persetujuan Syarat & Ketentuan dulu." }),
}).refine((d) => d.password === d.confirm, { path: ["confirm"], message: "Kata sandi tidak sama. Ketik ulang dengan teliti." });

/** 0–4: panjang ≥ 8, huruf besar+kecil, angka, simbol. */
export function passwordStrength(p: string) {
  let s = 0;
  if (p.length >= 8) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p) || p.length >= 12) s++;
  return p ? Math.max(1, s) : 0;
}

export function RegisterForm({ next }: { next: string | null }) {
  const router = useRouter();
  const id = useId();
  const [v, setV] = useState({ name: "", phone: "", email: "", password: "", confirm: "", agree: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const strength = passwordStrength(v.password);
  const labels = ["", "Lemah", "Cukup", "Kuat", "Sangat kuat"];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const r = registerSchema.safeParse(v);
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const { name, phone, email, password } = r.data;
      await api("/auth/register", { method: "POST", body: { name, phone, email, password, agree: true } });
      // Keranjang tamu digabung ke keranjang akun; kalau gagal, CartSync mencoba lagi.
      await mergeGuestCart().catch(() => undefined);
      router.replace(safeNext(next));
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) setErrors(err.fields);
      else setFormError(err instanceof ApiError ? err.message : "Gagal membuat akun. Coba lagi.");
      setLoading(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {formError ? <InfoBox tone="danger">{formError}</InfoBox> : null}
      <div>
        <label htmlFor={`${id}-n`} className="mb-1.5 block text-sm font-bold">Nama lengkap</label>
        <input id={`${id}-n`} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoComplete="name" placeholder="Nama sesuai penerima paket"
          aria-invalid={!!errors.name} aria-describedby={`${id}-ne`} className={cn(inputClass, "h-12")} />
        <FieldError id={`${id}-ne`} msg={errors.name} />
      </div>
      <div>
        <label htmlFor={`${id}-ph`} className="mb-1.5 block text-sm font-bold">Nomor WhatsApp</label>
        <div className="flex gap-2">
          <span className="grid h-12 w-14 place-items-center rounded-[11px] border border-line bg-bg font-bold" aria-hidden>+62</span>
          <input id={`${id}-ph`} value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} autoComplete="tel-national" inputMode="tel"
            placeholder="812 3456 7890" aria-invalid={!!errors.phone} aria-describedby={`${id}-phe ${id}-phh`} className={cn(inputClass, "h-12 flex-1")} />
        </div>
        {errors.phone ? <FieldError id={`${id}-phe`} msg={errors.phone} /> : <p id={`${id}-phh`} className="mt-1.5 text-xs text-muted">Untuk kabar pembayaran dan pengiriman.</p>}
      </div>
      <div>
        <label htmlFor={`${id}-e`} className="mb-1.5 block text-sm font-bold">Email <span className="font-normal text-muted">(opsional)</span></label>
        <input id={`${id}-e`} type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} autoComplete="email" placeholder="nama@email.com"
          aria-invalid={!!errors.email} aria-describedby={`${id}-ee`} className={cn(inputClass, "h-12")} />
        <FieldError id={`${id}-ee`} msg={errors.email} />
      </div>
      <div>
        <label htmlFor={`${id}-p`} className="mb-1.5 block text-sm font-bold">Kata sandi</label>
        <PasswordInput id={`${id}-p`} value={v.password} onChange={(password) => setV({ ...v, password })} placeholder="Minimal 8 karakter"
          autoComplete="new-password" invalid={!!errors.password} describedBy={`${id}-pe ${id}-ps`} />
        <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden>
          {[1, 2, 3, 4].map((n) => <span key={n} className={cn("h-1 rounded-full", n <= strength ? (strength >= 2 ? "bg-success" : "bg-warn") : "bg-line")} />)}
        </div>
        <p id={`${id}-ps`} className="sr-only" aria-live="polite">{strength ? `Kekuatan sandi: ${labels[strength]}` : ""}</p>
        <FieldError id={`${id}-pe`} msg={errors.password} />
      </div>
      <ConfirmField id={`${id}-pc`} value={v.confirm} onChange={(confirm) => setV({ ...v, confirm })} password={v.password} error={errors.confirm} />
      <div>
        <label className="flex cursor-pointer items-start gap-2.5 text-[15px]">
          <input type="checkbox" checked={v.agree} onChange={(e) => setV({ ...v, agree: e.target.checked })} aria-invalid={!!errors.agree}
            aria-describedby={`${id}-ae`} className="mt-1 size-[18px] accent-purple" />
          <span>Saya setuju dengan <Link href="/syarat" className="text-purple hover:underline">Syarat &amp; Ketentuan</Link> dan <Link href="/privasi" className="text-purple hover:underline">Kebijakan Privasi</Link> Frosmart.</span>
        </label>
        <FieldError id={`${id}-ae`} msg={errors.agree} />
      </div>
      <Button type="submit" block size="lg" className="h-[52px] rounded-xl" loading={loading}>Buat akun</Button>
      <p className="text-center text-[15px] text-muted">
        Sudah punya akun? <Link href={`/masuk${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-bold text-purple hover:underline">Masuk</Link>
      </p>
    </form>
  );
}

/* ---------- Lupa sandi ---------- */
type ForgotResult = { channel: "email"; sent_to: string; valid_minutes: number } | { channel: "admin"; admin_wa: string };

export function ForgotForm() {
  const id = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ForgotResult | null>(null);
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const send = async () => {
    setError("");
    if (!value.trim()) { setError("Isi nomor WhatsApp atau email yang terdaftar."); return; }
    setLoading(true);
    try {
      const r = await api<ForgotResult>("/auth/forgot", { method: "POST", body: { identifier: value } });
      setResult(r);
      setCooldown(45);
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.identifier ?? e.message) : "Gagal mengirim. Coba lagi.");
    } finally {
      setLoading(false);
    }
  };
  const adminLink = waLink(FROSMART_WA, `Halo Frosmart, saya lupa kata sandi akun ${value}.`);

  return (
    <form onSubmit={(e) => { e.preventDefault(); void send(); }} noValidate className="space-y-4">
      <p className="text-[15px] leading-relaxed">Masukkan nomor WhatsApp atau email akunmu. Kami kirim tautan untuk membuat kata sandi baru.</p>
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-bold">Nomor WhatsApp atau email</label>
        <input id={id} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="username" aria-invalid={!!error} aria-describedby={`${id}-e`}
          className={cn(inputClass, "h-12")} />
        <FieldError id={`${id}-e`} msg={error} />
      </div>
      <Button type="submit" block size="lg" className="h-[52px] rounded-xl" loading={loading} disabled={cooldown > 0}>Kirim tautan reset</Button>
      {result?.channel === "email" ? (
        <InfoBox tone="success">
          Tautan terkirim ke {result.sent_to}. Berlaku {result.valid_minutes} menit. Tidak masuk?{" "}
          {cooldown > 0 ? <>Kirim ulang dalam <span className="num">0:{String(cooldown).padStart(2, "0")}</span></> : <button type="button" onClick={send} className="font-bold text-purple underline">Kirim ulang</button>}
          {" "}atau <a href={adminLink} target="_blank" rel="noopener noreferrer" className="font-bold text-purple">chat admin</a>.
        </InfoBox>
      ) : null}
      {result?.channel === "admin" ? (
        <InfoBox>
          Akun dengan nomor ini belum punya email untuk tautan reset. <a href={adminLink} target="_blank" rel="noopener noreferrer" className="font-bold text-purple">Chat admin di WhatsApp {phoneDisplay(FROSMART_WA)}</a> untuk bantuan.
        </InfoBox>
      ) : null}
      <p className="text-center"><Link href="/masuk" className="text-sm font-bold text-purple hover:underline">← Kembali ke halaman masuk</Link></p>
    </form>
  );
}

/* ---------- Reset sandi (dari tautan email: #access_token=…&type=recovery) ---------- */
export function ResetForm() {
  const router = useRouter();
  const id = useId();
  const [token, setToken] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [error2, setError2] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1));
    setToken(h.get("type") === "recovery" ? h.get("access_token") : null);
    history.replaceState(null, "", window.location.pathname); // jangan simpan token di riwayat
  }, []);
  if (done) return <InfoBox tone="success">Kata sandi baru tersimpan. <Link href="/masuk" className="font-bold text-purple">Masuk sekarang</Link>.</InfoBox>;
  if (token === null) {
    return <InfoBox tone="danger">Tautan reset tidak valid atau sudah dipakai. <Link href="/lupa-sandi" className="font-bold underline">Minta tautan baru</Link>.</InfoBox>;
  }
  return (
    <form noValidate className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      setError(""); setError2("");
      if (pw.length < 8) { setError("Kata sandi minimal 8 karakter."); return; }
      if (pw !== pw2) { setError2(pw2 ? "Kata sandi tidak sama. Ketik ulang dengan teliti." : "Ulangi kata sandi."); return; }
      setLoading(true);
      try {
        await api("/auth/reset", { method: "POST", body: { access_token: token, password: pw } });
        setDone(true);
        setTimeout(() => router.push("/masuk"), 2500);
      } catch (err) {
        setError(err instanceof ApiError ? (err.fields.password ?? err.message) : "Gagal menyimpan. Coba lagi.");
      } finally {
        setLoading(false);
      }
    }}>
      <div>
        <label htmlFor={id} className="mb-1.5 block text-sm font-bold">Kata sandi baru</label>
        <PasswordInput id={id} value={pw} onChange={setPw} placeholder="Minimal 8 karakter" autoComplete="new-password" invalid={!!error} describedBy={`${id}-e`} />
        <FieldError id={`${id}-e`} msg={error} />
      </div>
      <ConfirmField id={`${id}-c`} value={pw2} onChange={setPw2} password={pw} error={error2 || undefined} label="Ulangi kata sandi baru" />
      <Button type="submit" block size="lg" className="h-[52px] rounded-xl" loading={loading}>Simpan kata sandi</Button>
    </form>
  );
}
