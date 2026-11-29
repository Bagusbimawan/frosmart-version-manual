import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { AdminMe, Permission } from "./types";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8080";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** GET dari Server Component. Cookie admin diteruskan apa adanya ke API Go. */
export async function apiGet<T>(path: string, opts: { notFoundOn404?: boolean } = {}): Promise<T> {
  const jar = await cookies();
  const res = await fetch(`${API}/api/v1/admin${path}`, {
    headers: { cookie: jar.toString(), accept: "application/json" },
    cache: "no-store",
  });
  if (res.status === 401) redirect("/login?sesi=habis");
  if (res.status === 404 && opts.notFoundOn404 !== false) notFound();
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
    throw new ApiError(res.status, body?.error?.code ?? "error", body?.error?.message ?? "Gagal memuat data.");
  }
  return (await res.json()) as T;
}

/** Admin yang sedang login (atau redirect ke /login). */
export async function requireAdmin(): Promise<AdminMe> {
  return apiGet<AdminMe>("/me", { notFoundOn404: false });
}

export const can = (me: AdminMe, p: Permission) => me.permissions.includes(p);
