"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useState } from "react";
import { Button, cn, inputClass } from "@frosmart/ui";
import { withBase } from "@/lib/base-path";

type Err = { kind: "invalid" | "locked" | "other"; message: string; remaining?: number; until?: string } | null;

function safeNext(n: string | null) {
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/";
}

/** Admin-Login--normal / --salah / --terkunci */
export function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const id = useId();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<Err>(sp.get("sesi") === "habis" ? { kind: "other", message: "Sesi berakhir. Silakan masuk lagi." } : null);
  const [fieldErr, setFieldErr] = useState<{ email?: string; password?: string }>({});

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fe: typeof fieldErr = {};
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) fe.email = "Tulis email admin yang valid.";
    if (!password) fe.password = "Isi kata sandi.";
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch("/api/v1/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" },
        body: JSON.stringify({ email: email.trim(), password, remember }),
      });
      if (res.ok) {
        router.replace(safeNext(sp.get("next")));
        router.refresh();
        return;
      }
      const b = (await res.json().catch(() => null)) as { error?: { code: string; message: string }; remaining?: number; locked_until_text?: string } | null;
      if (res.status === 423) setErr({ kind: "locked", message: "", until: b?.locked_until_text });
      else if (res.status === 401) setErr({ kind: "invalid", message: "", remaining: b?.remaining });
      else setErr({ kind: "other", message: b?.error?.message ?? "Gagal masuk. Coba lagi." });
      setLoading(false);
    } catch {
      setErr({ kind: "other", message: "Koneksi terputus. Periksa internet lalu coba lagi." });
      setLoading(false);
    }
  };

  const locked = err?.kind === "locked";
  return (
    <form onSubmit={submit} noValidate className="w-full max-w-[400px]" aria-describedby={err ? `${id}-err` : undefined}>
      <Image src={withBase("/brand/logo-full.png")} alt="Frosmart" width={129} height={32} className="mb-8 h-8 w-auto lg:hidden" />
      <h1 className="font-heading text-[34px] leading-none">Masuk</h1>
      <p className="mt-2 text-[15px] text-muted">Gunakan akun yang dibuat oleh pemilik.</p>

      {err ? (
        <div id={`${id}-err`} role="alert" className={cn("mt-5 rounded-xl border px-4 py-3 text-[14px] leading-relaxed",
          locked ? "border-[#f3c9a8] bg-warn-soft text-warn" : "border-[#f2b8b2] bg-danger-soft text-danger")}>
          {err.kind === "invalid" ? (
            <><b>Email atau kata sandi salah.</b>{err.remaining ? ` Sisa ${err.remaining} kali percobaan sebelum akun dikunci 15 menit.` : ""}</>
          ) : locked ? (
            <><b>Akun dikunci sementara.</b> Terlalu banyak percobaan gagal. Coba lagi pukul {err.until}, atau minta pemilik akun mereset kata sandi.</>
          ) : err.message}
        </div>
      ) : null}

      <div className="mt-5">
        <label htmlFor={`${id}-e`} className="mb-1.5 block text-[15px] font-bold">Email admin</label>
        <input id={`${id}-e`} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!fieldErr.email} aria-describedby={fieldErr.email ? `${id}-ee` : undefined} className={cn(inputClass, "h-12")} />
        {fieldErr.email ? <p id={`${id}-ee`} className="mt-1.5 text-sm text-danger">{fieldErr.email}</p> : null}
      </div>
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor={`${id}-p`} className="text-[15px] font-bold">Kata sandi</label>
          <Link href="/lupa-sandi" className="text-sm font-bold text-purple hover:underline">Lupa kata sandi?</Link>
        </div>
        <div className="relative">
          <input id={`${id}-p`} type={show ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
            aria-invalid={err?.kind === "invalid" || !!fieldErr.password} aria-describedby={fieldErr.password ? `${id}-pe` : undefined} className={cn(inputClass, "h-12 pr-16")} />
          <button type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={show ? "Sembunyikan kata sandi" : "Lihat kata sandi"}
            className="absolute inset-y-0 right-3 my-auto h-8 px-1 text-sm font-bold text-purple">{show ? "Tutup" : "Lihat"}</button>
        </div>
        {fieldErr.password ? <p id={`${id}-pe`} className="mt-1.5 text-sm text-danger">{fieldErr.password}</p> : null}
      </div>
      <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-[15px]">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-[18px] accent-purple" />
        Ingat perangkat ini 7 hari
      </label>
      <Button type="submit" block size="lg" className="mt-5 h-[50px] rounded-xl" loading={loading} disabled={locked}>Masuk ke panel admin</Button>
      <p className="mt-6 border-t border-line pt-5 text-[13px] leading-relaxed text-muted">
        Belum punya akun? Minta pemilik menambahkanmu di menu <b className="text-ink/80">Akun admin</b>. Pembeli dan dapur mitra tidak masuk lewat halaman ini.
      </p>
    </form>
  );
}
