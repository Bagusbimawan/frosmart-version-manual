import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ADMIN_ORIGIN, adminCookies, adminPath, loginAsAdmin } from "./admin-session";
import { loginAsBuyer } from "./session";

/** WCAG 2.1 AA (axe-core) di layar utama pembeli & admin. Pelanggaran serius/kritis = gagal. */
const check = async (page: import("@playwright/test").Page, path: string, out: string[]) => {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  for (const v of r.violations.filter((x) => x.impact === "serious" || x.impact === "critical"))
    out.push(`${path} ${v.id} → ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
};

test("pembeli", async ({ page, context, baseURL }) => {
  await loginAsBuyer(context, baseURL!);
  const out: string[] = [];
  for (const p of ["/", "/keranjang", "/pesanan", "/notifikasi", "/akun"]) await check(page, p, out);
  expect(out).toEqual([]);
});

test("admin", async ({ browser, isMobile }) => {
  const ctx = await browser.newContext({ baseURL: ADMIN_ORIGIN, ...(isMobile ? { viewport: { width: 402, height: 874 }, isMobile: true } : {}) });
  await loginAsAdmin(ctx, await adminCookies());
  const page = await ctx.newPage();
  const out: string[] = [];
  for (const p of ["/", "/verifikasi", "/pesanan", "/komplain", "/laporan"]) await check(page, adminPath(p), out);
  expect(out).toEqual([]);
  await ctx.close();
});
