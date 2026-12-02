import crypto from "node:crypto";
import { request, type APIRequestContext, type BrowserContext } from "@playwright/test";
import pg from "pg";
import { PNG } from "./session";

/**
 * Sesi admin untuk tes: JWT HS256 (auth_user_id admin) + baris admin_sessions.
 * Butuh E2E_DATABASE_URL (database tes yang sama dengan API) dan E2E_ADMIN_AUTH_USER_ID.
 */
function token(sub: string) {
  const secret = process.env.E2E_JWT_SECRET!;
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ sub, iss: "frosmart", aud: "authenticated", role: "authenticated", iat: now, exp: now + 3600 });
  return `${head}.${body}.${crypto.createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url")}`;
}

/** Alamat panel admin lengkap, mis. http://localhost:3000/admin (satu domain dengan web). */
export const ADMIN_URL = (process.env.E2E_ADMIN_URL ?? "http://localhost:3001/admin").replace(/\/$/, "");
export const ADMIN_ORIGIN = new URL(ADMIN_URL).origin;
const ADMIN_BASE = new URL(ADMIN_URL).pathname.replace(/\/$/, "");
/** Path halaman admin, mis. adminPath("/verifikasi") → "/admin/verifikasi". Pakai dengan baseURL ADMIN_ORIGIN. */
export const adminPath = (p: string) => `${ADMIN_BASE}${p}`;

export async function adminCookies() {
  const sub = process.env.E2E_ADMIN_AUTH_USER_ID;
  const db = process.env.E2E_DATABASE_URL;
  if (!sub || !db) throw new Error("E2E_ADMIN_AUTH_USER_ID dan E2E_DATABASE_URL wajib diisi untuk tes admin");
  const c = new pg.Client({ connectionString: db });
  await c.connect();
  try {
    const r = await c.query("INSERT INTO admin_sessions (admin_id) SELECT id FROM admins WHERE auth_user_id = $1 RETURNING id", [sub]);
    if (!r.rowCount) throw new Error("admin dengan auth_user_id itu tidak ada di seed");
    return { fma_at: token(sub), fma_sid: r.rows[0].id as string };
  } finally {
    await c.end();
  }
}

export async function loginAsAdmin(ctx: BrowserContext, c: Awaited<ReturnType<typeof adminCookies>>) {
  await ctx.addCookies(Object.entries(c).map(([name, value]) => ({ name, value, url: ADMIN_ORIGIN, httpOnly: true, sameSite: "Lax" as const })));
}

/** Klien API admin (lewat origin admin, sama seperti browser). */
export async function adminApi(c: Awaited<ReturnType<typeof adminCookies>>): Promise<APIRequestContext> {
  return request.newContext({
    baseURL: `${ADMIN_ORIGIN}/api/v1/admin/`,
    extraHTTPHeaders: { Cookie: `fma_at=${c.fma_at}; fma_sid=${c.fma_sid}`, "X-Requested-With": "fetch" },
  });
}

/** Presign → PUT ke storage → konfirmasi. `api` diarahkan ke prefix API pembeli atau admin. */
export async function upload(api: APIRequestContext, prefix: string, purpose: string): Promise<string> {
  const p = await api.post(`${prefix}uploads/presign`, { data: { purpose, mime: "image/png", size: PNG.length } });
  if (!p.ok()) throw new Error(`presign ${p.status()} ${await p.text()}`);
  const { upload_id, key, url, headers } = await p.json();
  const put = await fetch(url, { method: "PUT", headers, body: PNG });
  if (!put.ok) throw new Error(`PUT storage ${put.status}`);
  const c = await api.post(`${prefix}uploads/confirm`, { data: { key } });
  if (!c.ok()) throw new Error(`confirm ${c.status()} ${await c.text()}`);
  return upload_id;
}
