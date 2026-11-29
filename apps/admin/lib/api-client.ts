"use client";

import type { ApiErrorBody } from "./types";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

/** Sesi berakhir (8 jam tidak aktif / dicabut): tampilkan dialog "Sesi berakhir" (Admin-Kondisi #11). */
export const SESSION_EVENT = "frosmart-admin-session-expired";

/** Panggilan dari browser ke /api/v1/admin (same-origin, cookie HttpOnly ikut otomatis). */
export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/admin${path}`, {
      method: init.method ?? "GET",
      headers: {
        "X-Requested-With": "fetch",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: "same-origin",
      signal: init.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "network", "Koneksi terputus. Periksa internet lalu coba lagi.");
  }
  if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(SESSION_EVENT));
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, body?.error.code ?? "error", body?.error.message ?? "Terjadi kesalahan. Coba lagi.", body?.error.fields ?? {});
  }
  return (await res.json()) as T;
}
