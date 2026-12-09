import { NextResponse, type NextRequest } from "next/server";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8080";

/** Rute yang wajib login. Tamu diarahkan ke /masuk?next=… */
const PROTECTED = ["/akun", "/checkout", "/pesanan", "/notifikasi", "/bayar"];

/**
 * Alamat publik untuk redirect. Di balik Caddy, req.nextUrl berisi alamat internal (127.0.0.1/localhost:1300x),
 * jadi host & protokol diambil dari header yang diteruskan Caddy.
 */
function publicURL(req: NextRequest, pathAndQuery: string): URL {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")).split(",")[0]!.trim();
  return new URL(pathAndQuery, `${proto}://${host}`);
}

function tokenExpiringSoon(token: string | undefined): boolean {
  if (!token) return true;
  try {
    const payload = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { exp?: number };
    return !payload.exp || payload.exp * 1000 < Date.now() + 30_000;
  } catch {
    return true;
  }
}

/**
 * Access token 15 menit. Sebelum Server Component merender, token yang hampir habis diputar lewat
 * POST /auth/refresh, cookie baru dipasang ke browser DAN ke request yang sedang diproses.
 */
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Portal penjual (/penjual) memakai cookie sendiri (fmk_*), terpisah dari akun pembeli (fm_*).
  const seller = path === "/penjual" || path.startsWith("/penjual/");
  const [atName, rtName, refreshPath] = seller ? ["fmk_at", "fmk_rt", "/kitchen/auth/refresh"] : ["fm_at", "fm_rt", "/auth/refresh"];
  const at = req.cookies.get(atName)?.value;
  const rt = req.cookies.get(rtName)?.value;
  let loggedIn = !!at && !tokenExpiringSoon(at);
  const setCookies: string[] = [];

  if (!loggedIn && rt) {
    try {
      const res = await fetch(`${API}/api/v1${refreshPath}`, {
        method: "POST",
        headers: { cookie: `${rtName}=${rt}`, "X-Requested-With": "middleware" },
      });
      setCookies.push(...res.headers.getSetCookie());
      loggedIn = res.ok;
    } catch {
      /* API tidak terjangkau: biarkan halaman menangani */
    }
  }

  // Halaman tanpa login: masuk, dan tautan aktivasi/atur ulang sandi dari admin.
  const sellerPublic = path === "/penjual/masuk" || path.startsWith("/penjual/aktivasi/");
  const needsLogin = seller ? !sellerPublic : PROTECTED.some((p) => path === p || path.startsWith(p + "/"));
  if (!loggedIn && needsLogin) {
    const login = seller ? "/penjual/masuk" : "/masuk";
    const redirect = NextResponse.redirect(publicURL(req, `${login}?next=${encodeURIComponent(path + req.nextUrl.search)}`));
    setCookies.forEach((c) => redirect.headers.append("set-cookie", c));
    return redirect;
  }

  if (setCookies.length === 0) return NextResponse.next();

  // Teruskan token baru ke Server Component pada request ini juga.
  const fresh = new Map(req.cookies.getAll().map((c) => [c.name, c.value]));
  for (const c of setCookies) {
    const [pair] = c.split(";");
    const [name, ...v] = pair!.split("=");
    const value = v.join("=");
    if (/max-age=-1|max-age=0/i.test(c) || value === "") fresh.delete(name!.trim());
    else fresh.set(name!.trim(), value);
  }
  const headers = new Headers(req.headers);
  headers.set("cookie", [...fresh].map(([k, v]) => `${k}=${v}`).join("; "));
  const res = NextResponse.next({ request: { headers } });
  setCookies.forEach((c) => res.headers.append("set-cookie", c));
  return res;
}

export const config = {
  matcher: ["/((?!api/|_next/|brand/|img/|icon.png|favicon.ico|robots.txt).*)"],
};
