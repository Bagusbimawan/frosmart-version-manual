import { NextResponse, type NextRequest } from "next/server";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8080";
const PUBLIC = ["/login", "/lupa-sandi", "/reset-sandi"];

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
 * Panel admin wajib login. Access token (15 menit) yang hampir habis diputar lewat
 * POST /admin/auth/refresh sebelum Server Component merender; cookie baru diteruskan ke browser dan request ini.
 */
export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (PUBLIC.some((p) => path === p || path.startsWith(p + "/"))) return NextResponse.next();

  const sid = req.cookies.get("fma_sid")?.value;
  const at = req.cookies.get("fma_at")?.value;
  const toLogin = () => {
    const q = path === "/" ? "" : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
    return NextResponse.redirect(publicURL(req, `${req.nextUrl.basePath}/login${q}`));
  };
  if (!sid) return toLogin();
  if (!tokenExpiringSoon(at)) return NextResponse.next();

  let setCookies: string[] = [];
  try {
    const res = await fetch(`${API}/api/v1/admin/auth/refresh`, {
      method: "POST",
      headers: { cookie: req.headers.get("cookie") ?? "", "X-Requested-With": "middleware" },
    });
    setCookies = res.headers.getSetCookie();
    if (!res.ok) {
      const r = toLogin();
      setCookies.forEach((c) => r.headers.append("set-cookie", c));
      return r;
    }
  } catch {
    return NextResponse.next();
  }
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
  matcher: ["/((?!api/|_next/|brand/|icon.png|favicon.ico|robots.txt).*)"],
};
