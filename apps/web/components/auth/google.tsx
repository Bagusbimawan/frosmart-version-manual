"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Button, SkeletonList, cn, inputClass } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";
import { mergeGuestCart } from "@/lib/cart";
import { InfoBox } from "./AuthShell";

const safeNext = (n: string | null) => (n && n.startsWith("/") && !n.startsWith("//") ? n : "/");

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

const ERRORS: Record<string, string> = {
  batal: "Masuk dengan Google dibatalkan.",
  kedaluwarsa: "Sesi masuk dengan Google kedaluwarsa. Coba lagi.",
  gagal: "Gagal masuk dengan Google. Coba lagi, atau masuk dengan nomor WhatsApp.",
  email: "Email Google-mu belum terverifikasi. Pakai akun Google lain atau masuk dengan nomor WhatsApp.",
  diblokir: "Akunmu diblokir. Hubungi WhatsApp Frosmart 0838-7935-7540.",
  nonaktif: "Masuk dengan Google belum tersedia.",
};

/** Tombol "Lanjut dengan Google" + pesan error dari callback (?google=…). */
export function GoogleSignIn({ next, error, label = "Masuk dengan Google" }: { next: string | null; error?: string | null; label?: string }) {
  const href = `/api/v1/auth/google/start${next ? `?next=${encodeURIComponent(safeNext(next))}` : ""}`;
  return (
    <div className="mb-5 space-y-4">
      {error && ERRORS[error] ? <InfoBox tone="danger">{ERRORS[error]}</InfoBox> : null}
      <a href={href} className="flex h-[52px] w-full items-center justify-center gap-3 rounded-xl border border-ink/80 bg-white text-[15px] font-bold hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple">
        <GoogleMark />{label}
      </a>
      <div className="flex items-center gap-3 text-sm text-muted" aria-hidden>
        <span className="h-px flex-1 bg-line" />atau<span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}

interface Pending { mode: "new" | "link"; email: string; name: string; next: string }

/** /masuk/google — lengkapi nomor WhatsApp (akun baru) atau buktikan kata sandi (tautkan akun lama). */
export function GoogleFinish() {
  const router = useRouter();
  const id = useId();
  const [p, setP] = useState<Pending | null>(null);
  const [gone, setGone] = useState(false);
  const [mode, setMode] = useState<"new" | "link" | "link-phone">("new");
  const [v, setV] = useState({ name: "", phone: "", agree: false, password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api<Pending>("/auth/google/pending")
      .then((d) => { setP(d); setMode(d.mode); setV((x) => ({ ...x, name: d.name })); })
      .catch(() => setGone(true));
  }, []);

  const done = async (next: string) => {
    await mergeGuestCart().catch(() => undefined);
    router.replace(safeNext(next));
    router.refresh();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    setFormError("");
    setErrors({});
    setLoading(true);
    try {
      if (mode === "new") {
        const r = await api<{ next: string }>("/auth/google/complete", { method: "POST", body: { name: v.name, phone: v.phone, agree: v.agree } });
        return await done(r.next);
      }
      const r = await api<{ next: string }>("/auth/google/link", { method: "POST", body: { password: v.password, phone: mode === "link-phone" ? v.phone : "" } });
      return await done(r.next);
    } catch (err) {
      if (err instanceof ApiError && err.code === "phone_registered") {
        setMode("link-phone");
        setFormError(err.message);
      } else if (err instanceof ApiError && err.status === 410) {
        setGone(true);
      } else if (err instanceof ApiError && Object.keys(err.fields).length) {
        setErrors(err.fields);
      } else {
        setFormError(err instanceof ApiError ? err.message : "Gagal menyimpan. Coba lagi.");
      }
      setLoading(false);
    }
  };

  if (gone) {
    return (
      <div className="space-y-4">
        <InfoBox tone="danger">Sesi masuk dengan Google sudah habis atau tidak ditemukan.</InfoBox>
        <Link href="/masuk" className="flex h-[52px] items-center justify-center rounded-xl bg-purple font-bold text-white">Kembali ke halaman Masuk</Link>
      </div>
    );
  }
  if (!p) return <SkeletonList rows={3} />;

  const err = (k: string) => (errors[k] ? <p id={`${id}-${k}-e`} className="mt-1.5 text-sm text-danger">{errors[k]}</p> : null);
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="rounded-xl bg-bg px-4 py-3 text-[15px]">Google: <b className="break-all">{p.email}</b></p>
      {formError ? <InfoBox tone={mode === "link-phone" ? "yellow" : "danger"}>{formError}</InfoBox> : null}

      {mode === "new" ? (
        <>
          <div>
            <label htmlFor={`${id}-n`} className="mb-1.5 block text-sm font-bold">Nama lengkap</label>
            <input id={`${id}-n`} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} autoComplete="name"
              aria-invalid={!!errors.name} aria-describedby={`${id}-name-e`} className={cn(inputClass, "h-12")} />
            {err("name")}
          </div>
          <div>
            <label htmlFor={`${id}-ph`} className="mb-1.5 block text-sm font-bold">Nomor WhatsApp</label>
            <div className="flex gap-2">
              <span className="grid h-12 w-14 place-items-center rounded-[11px] border border-line bg-bg font-bold" aria-hidden>+62</span>
              <input id={`${id}-ph`} value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} autoComplete="tel-national" inputMode="tel"
                placeholder="812 3456 7890" aria-invalid={!!errors.phone} aria-describedby={`${id}-phone-e ${id}-phh`} className={cn(inputClass, "h-12 flex-1")} />
            </div>
            {errors.phone ? err("phone") : <p id={`${id}-phh`} className="mt-1.5 text-xs text-muted">Wajib, untuk kabar pembayaran dan pengiriman.</p>}
          </div>
          <div>
            <label className="flex cursor-pointer items-start gap-2.5 text-[15px]">
              <input type="checkbox" checked={v.agree} onChange={(e) => setV({ ...v, agree: e.target.checked })} aria-invalid={!!errors.agree}
                aria-describedby={`${id}-agree-e`} className="mt-1 size-[18px] accent-purple" />
              <span>Saya setuju dengan <Link href="/syarat" className="text-purple hover:underline">Syarat &amp; Ketentuan</Link> dan <Link href="/privasi" className="text-purple hover:underline">Kebijakan Privasi</Link> Frosmart.</span>
            </label>
            {err("agree")}
          </div>
          <Button type="submit" block size="lg" className="h-[52px] rounded-xl" loading={loading}>Buat akun</Button>
        </>
      ) : (
        <>
          {mode === "link" ? (
            <InfoBox>Email ini sudah terdaftar di Frosmart. Masukkan kata sandi akunmu sekali untuk menautkan Google. Setelah itu kamu bisa masuk dengan Google.</InfoBox>
          ) : (
            <p className="text-[15px]">Nomor <b>{v.phone}</b> · <button type="button" className="font-bold text-purple hover:underline" onClick={() => { setMode("new"); setFormError(""); }}>Ganti nomor</button></p>
          )}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor={`${id}-pw`} className="text-sm font-bold">Kata sandi akun Frosmart</label>
              <Link href="/lupa-sandi" className="text-sm font-bold text-purple hover:underline">Lupa kata sandi?</Link>
            </div>
            <input id={`${id}-pw`} type="password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} autoComplete="current-password"
              aria-invalid={!!errors.password} aria-describedby={`${id}-password-e`} className={cn(inputClass, "h-12")} />
            {err("password")}
          </div>
          <Button type="submit" block size="lg" className="h-[52px] rounded-xl" loading={loading}>Tautkan &amp; masuk</Button>
        </>
      )}
      <p className="text-center text-[15px] text-muted"><Link href="/masuk" className="font-bold text-purple hover:underline">Batal, kembali ke Masuk</Link></p>
    </form>
  );
}
