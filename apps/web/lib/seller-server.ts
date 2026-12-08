import "server-only";
import { cookies } from "next/headers";
import { apiGet, ApiError } from "./api-server";
import type { SellerMe } from "./seller";

/** Akun penjual yang sedang login, atau null. */
export async function getSellerMe(): Promise<SellerMe | null> {
  const jar = await cookies();
  if (!jar.has("fmk_at") && !jar.has("fmk_rt")) return null;
  try {
    return await apiGet<SellerMe>("/kitchen/me", { notFoundOn404: false });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
}
