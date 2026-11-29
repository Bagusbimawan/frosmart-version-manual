import type { NextConfig } from "next";

const API = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8080";
const storage = new URL(process.env.NEXT_PUBLIC_STORAGE_URL ?? "http://127.0.0.1:54321");

const config: NextConfig = {
  output: "standalone",
  transpilePackages: ["@frosmart/ui"],
  poweredByHeader: false,
  // Browser memanggil /api/* di origin yang sama (cookie HttpOnly first-party); diteruskan ke API Go.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/api/:path*` }];
  },
  images: {
    remotePatterns: [{ protocol: storage.protocol.replace(":", "") as "http" | "https", hostname: storage.hostname, port: storage.port }],
  },
};

export default config;
