import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Providers } from "@/components/layout/Providers";
import "./globals.css";

// Font disimpan di repo (packages/ui/assets/fonts, lisensi OFL) supaya build tidak bergantung pada Google Fonts.
// Argumen next/font harus literal (dianalisis saat build).
const bricolage = localFont({
  src: [
    { path: "../../../packages/ui/assets/fonts/bricolage-grotesque-800.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-bricolage",
  display: "swap",
});
const figtree = localFont({
  src: [
    { path: "../../../packages/ui/assets/fonts/figtree-400.woff2", weight: "400", style: "normal" },
    { path: "../../../packages/ui/assets/fonts/figtree-500.woff2", weight: "500", style: "normal" },
    { path: "../../../packages/ui/assets/fonts/figtree-600.woff2", weight: "600", style: "normal" },
    { path: "../../../packages/ui/assets/fonts/figtree-700.woff2", weight: "700", style: "normal" },
    { path: "../../../packages/ui/assets/fonts/figtree-800.woff2", weight: "800", style: "normal" },
  ],
  variable: "--font-figtree",
  display: "swap",
});
const plex = localFont({
  src: [
    { path: "../../../packages/ui/assets/fonts/ibm-plex-mono-500.woff2", weight: "500", style: "normal" },
    { path: "../../../packages/ui/assets/fonts/ibm-plex-mono-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Frosmart — Marketplace Frozen Food dari UMKM Lokal", template: "%s · Frosmart" },
  description: "Belanja dimsum, bakso, ayam, seafood, dan makanan beku lain dari UMKM lokal. Dikirim dengan box berpendingin ke Jabodetabek.",
};

export const viewport: Viewport = { themeColor: "#2A1458", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${bricolage.variable} ${figtree.variable} ${plex.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
