import crypto from "node:crypto";
import type { BrowserContext } from "@playwright/test";

/** Token akses HS256 (sama dengan auth.Local) untuk pembeli seed (hanya lingkungan tes). */
export function buyerToken(): string {
  const secret = process.env.E2E_JWT_SECRET;
  const sub = process.env.E2E_AUTH_USER_ID;
  if (!secret || !sub) throw new Error("E2E_JWT_SECRET dan E2E_AUTH_USER_ID wajib diisi");
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64({ sub, iss: "frosmart", aud: "authenticated", role: "authenticated", iat: now, exp: now + 3600 });
  const sig = crypto.createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}

export async function loginAsBuyer(ctx: BrowserContext, baseURL: string) {
  await ctx.addCookies([{ name: "fm_at", value: buyerToken(), url: baseURL, httpOnly: true, sameSite: "Lax" }]);
}

// PNG 1×1 untuk bukti transfer.
export const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
