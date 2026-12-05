import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

// Versi aplikasi (semantic versioning) dari package.json root monorepo, satu sumber untuk web & admin.
const APP_VERSION = (JSON.parse(readFileSync(join(__dirname, "../../package.json"), "utf8")) as { version: string }).version;

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8080";
const storage = new URL(process.env.NEXT_PUBLIC_STORAGE_URL ?? "http://127.0.0.1:54321");

const config: NextConfig = {
  // Satu domain dengan web pembeli: frosmart.id/admin (lihat lib/base-path.ts).
  basePath: "/admin",
  output: "standalone",
  transpilePackages: ["@frosmart/ui"],
  poweredByHeader: false,
  env: { NEXT_PUBLIC_APP_VERSION: APP_VERSION },
  // Browser memanggil /api/* di origin yang sama (cookie HttpOnly first-party); diteruskan ke API Go.
  async rewrites() {
    // basePath: false → /api (tanpa /admin) tetap diteruskan ke API saat panel dijalankan sendiri (dev :3001).
    // Di produksi /api ditangani web pembeli di domain yang sama, hasilnya sama.
    return [{ source: "/api/:path*", destination: `${API}/api/:path*`, basePath: false }];
  },
  images: {
    remotePatterns: [{ protocol: storage.protocol.replace(":", "") as "http" | "https", hostname: storage.hostname, port: storage.port }],
  },
};

export default config;
