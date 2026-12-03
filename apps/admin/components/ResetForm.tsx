"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Button, cn, inputClass } from "@frosmart/ui";

export function ResetForm() {
  const id = useId();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [error2, setError2] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1));
    setToken(h.get("type") === "recovery" ? h.get("access_token") : null);
    history.replaceState(null, "", window.location.pathname);
  }, []);
  if (token === undefined) return null;
  return (
    <div className="w-full max-w-[400px]">
      <h1 className="font-heading text-[34px] leading-none">Kata sandi baru</h1>
      {done ? (
        <p role="status" className="mt-5 rounded-xl bg-success-soft px-4 py-3 text-success">Tersimpan. <Link href="/login" className="font-bold underline">Masuk sekarang</Link>.</p>
      ) : token === null ? (
        <p role="alert" className="mt-5 rounded-xl bg-danger-soft px-4 py-3 text-danger">Tautan tidak valid atau sudah dipakai. <Link href="/lupa-sandi" className="font-bold underline">Minta tautan baru</Link>.</p>
      ) : (
        <form className="mt-5" onSubmit={async (e) => {
          e.preventDefault();
          setError(""); setError2("");
          if (pw.length < 10) { setError("Kata sandi admin minimal 10 karakter."); return; }
          if (pw !== pw2) { setError2(pw2 ? "Kata sandi tidak sama. Ketik ulang dengan teliti." : "Ulangi kata sandi."); return; }
          setLoading(true);
          const res = await fetch("/api/v1/admin/auth/reset", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "fetch" }, body: JSON.stringify({ access_token: token, password: pw }) }).catch(() => null);
          setLoading(false);
          if (res?.ok) setDone(true);
          else {
            const b = (await res?.json().catch(() => null)) as { error?: { message: string; fields?: Record<string, string> } } | null;
            setError(b?.error?.fields?.password ?? b?.error?.message ?? "Gagal menyimpan. Coba lagi.");
          }
        }}>
          <label htmlFor={id} className="mb-1.5 block text-[15px] font-bold">Kata sandi baru</label>
          <input id={id} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={!!error} aria-describedby={`${id}-e`} className={cn(inputClass, "h-12")} />
          {error ? <p id={`${id}-e`} className="mt-1.5 text-sm text-danger">{error}</p> : null}
          <label htmlFor={`${id}-c`} className="mb-1.5 mt-4 block text-[15px] font-bold">Ulangi kata sandi baru</label>
          <input id={`${id}-c`} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-invalid={!!error2 && pw2 !== pw} aria-describedby={`${id}-ce`} className={cn(inputClass, "h-12")} />
          {pw2 && pw2 === pw ? <p id={`${id}-ce`} className="mt-1.5 text-sm text-success">Kata sandi cocok.</p>
            : error2 ? <p id={`${id}-ce`} className="mt-1.5 text-sm text-danger">{error2}</p> : null}
          <Button type="submit" block size="lg" className="mt-5 h-[50px] rounded-xl" loading={loading}>Simpan kata sandi</Button>
        </form>
      )}
    </div>
  );
}
