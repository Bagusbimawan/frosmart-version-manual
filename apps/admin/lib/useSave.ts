"use client";

import { useState } from "react";
import { useToast } from "@frosmart/ui";
import { api, ApiError } from "./api-client";

/** Simpan dengan pola standar: error per kolom, toast berhasil/gagal (+ Coba lagi). */
export function useSave() {
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async <T,>(path: string, method: string, body: unknown, ok: string, opts: { quiet?: boolean } = {}): Promise<T | null> => {
    setBusy(true);
    setErrors({});
    try {
      const r = await api<T>(path, { method, body });
      if (!opts.quiet) toast({ title: ok });
      return r;
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields);
      else toast({ tone: "error", title: "Gagal menyimpan", description: e instanceof ApiError && e.status ? e.message : "Koneksi terputus. Isian masih ada di layar — coba lagi.", action: { label: "Coba lagi", onClick: () => void save(path, method, body, ok, opts) } });
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { save, errors, setErrors, busy };
}
