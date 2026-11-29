import { defineConfig, devices } from "@playwright/test";

/**
 * Tes alur pembeli (Playwright). Butuh web + API yang sudah berjalan dengan data seed:
 *   E2E_BASE_URL     (default http://localhost:3000)
 *   E2E_JWT_SECRET   rahasia HS256 yang sama dengan SUPABASE_JWT_SECRET di API (lingkungan tes)
 *   E2E_AUTH_USER_ID auth_user_id milik pembeli seed (Rina)
 * Sesi dibuat dengan cookie fm_at bertanda tangan, jadi tes tidak bergantung pada Supabase Auth.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
    locale: "id-ID",
    timezoneId: "Asia/Jakarta",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 402, height: 874 } } },
  ],
});
