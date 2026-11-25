import "server-only";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { Me } from "./types";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8080";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** GET dari Server Component. Cookie sesi diteruskan apa adanya ke API Go. */
export async function apiGet<T>(path: string, opts: { notFoundOn404?: boolean } = {}): Promise<T> {
  const jar = await cookies();
  const res = await fetch(`${API}/api/v1${path}`, {
    headers: { cookie: jar.toString(), accept: "application/json" },
    cache: "no-store",
  });
  if (res.status === 404 && opts.notFoundOn404 !== false) notFound();
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    throw new ApiError(res.status, body?.error?.code ?? "error", body?.error?.message ?? "Gagal memuat data.");
  }
  return (await res.json()) as T;
}

/** Pembeli yang sedang login, atau null. */
export async function getMe(): Promise<Me | null> {
  const jar = await cookies();
  if (!jar.has("fm_at") && !jar.has("fm_rt")) return null;
  try {
    return await apiGet<Me>("/me", { notFoundOn404: false });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
}
