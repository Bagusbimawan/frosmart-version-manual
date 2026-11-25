// Screenshot halaman untuk dibandingkan dengan reference/screens.
// node scripts/shot.mjs <outDir> <base> <name>=<path>[@m] ...   (@m = mobile 402px)
import { chromium } from "@playwright/test";

const [outDir, base, ...pages] = process.argv.slice(2);
const browser = await chromium.launch();
for (const spec of pages) {
  const i = spec.indexOf("=");
  const name = spec.slice(0, i), rest = spec.slice(i + 1);
  const mobile = rest.endsWith("@m");
  const path = mobile ? rest.slice(0, -2) : rest;
  const ctx = await browser.newContext(mobile
    ? { viewport: { width: 402, height: 874 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  if (process.env.COOKIE) {
    await ctx.addCookies(process.env.COOKIE.split(";").map((c) => {
      const [k, v] = c.trim().split("=");
      return { name: k, value: v, url: base };
    }));
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(base + path, { waitUntil: "networkidle" });
  if (process.env.ACTION) await eval(`(async () => { ${process.env.ACTION} })()`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: !process.env.VIEWPORT });
  console.log(name, errors.length ? "ERR " + errors.join(" | ").slice(0, 300) : "ok");
  await ctx.close();
}
await browser.close();
