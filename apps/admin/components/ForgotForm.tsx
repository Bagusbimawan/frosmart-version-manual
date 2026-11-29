"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Button, cn, inputClass } from "@frosmart/ui";

export function ForgotForm() {
  const id = useId();
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const res = await fetch("/api/v1/admin/auth/forgot", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" }, body: JSON.stringify({ email: email.trim() }),
    }).catch(() => null);
    const b = (await res?.json().catch(() => null)) as { message?: string; error?: { message: string } } | null;
    setMsg(b?.message ?? b?.error?.message ?? "Koneksi terputus. Coba lagi.");
    setLoading(false);
  };
  return (
    <form onSubmit={submit} className="w-full max-w-[400px]">
      <h1 className="font-heading text-[34px] leading-none">Lupa kata sandi</h1>
      <p className="mt-2 text-[15px] text-muted">Tautan atur ulang dikirim ke email admin. Kalau tidak masuk, minta pemilik mereset kata sandimu.</p>
      {msg ? <p role="status" className="mt-5 rounded-xl bg-success-soft px-4 py-3 text-[14px] text-success">{msg}</p> : null}
      <label htmlFor={`${id}-e`} className="mb-1.5 mt-5 block text-[15px] font-bold">Email admin</label>
      <input id={`${id}-e`} type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={cn(inputClass, "h-12")} />
      <Button type="submit" block size="lg" className="mt-5 h-[50px] rounded-xl" loading={loading}>Kirim tautan</Button>
      <Link href="/login" className="mt-4 inline-block text-sm font-bold text-purple hover:underline">Kembali ke halaman masuk</Link>
    </form>
  );
}
