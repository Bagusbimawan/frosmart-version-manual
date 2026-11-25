"use client";

import { useId, useState } from "react";
import { Button, useToast } from "@frosmart/ui";
import { api, ApiError } from "@/lib/api-client";

/** "Minta produk ini" → POST /product-requests (Cari--kosong.jpg). */
export function RequestProduct({ keyword, compact }: { keyword: string; compact?: boolean }) {
  const [value, setValue] = useState(keyword);
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const [error, setError] = useState("");
  const toast = useToast();
  const id = useId();
  const submit = async () => {
    setState("loading");
    setError("");
    try {
      const r = await api<{ message: string }>("/product-requests", { method: "POST", body: { keyword: value } });
      setState("done");
      toast({ title: "Permintaan terkirim", description: r.message });
    } catch (e) {
      setState("idle");
      setError(e instanceof ApiError ? (e.fields.keyword ?? e.message) : "Gagal mengirim. Coba lagi.");
    }
  };
  if (compact) {
    return (
      <div>
        <Button block size="lg" onClick={submit} loading={state === "loading"} disabled={state === "done"}>
          {state === "done" ? "Permintaan terkirim" : "Minta produk ini"}
        </Button>
        {error ? <p className="mt-2 text-sm text-danger" role="alert">{error}</p> : null}
      </div>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="flex max-w-[520px] gap-2.5">
        <label htmlFor={id} className="sr-only">Nama produk yang diminta</label>
        <input id={id} value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={!!error} aria-describedby={`${id}-note`}
          className="h-[46px] flex-1 rounded-xl border border-line bg-white px-3.5 text-[15px] focus:border-purple focus:outline-none" />
        <Button type="submit" size="lg" className="h-[46px] rounded-xl" loading={state === "loading"} disabled={state === "done"}>
          {state === "done" ? "Terkirim" : "Minta produk ini"}
        </Button>
      </div>
      {error ? <p className="mt-2 text-sm text-danger" role="alert">{error}</p> : null}
      <p id={`${id}-note`} className="mt-2.5 text-xs text-muted">Kami kabari lewat WhatsApp kalau produknya sudah ada.</p>
    </form>
  );
}
