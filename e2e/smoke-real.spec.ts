import { expect, test } from "@playwright/test";
import { ADMIN_ORIGIN, adminPath } from "./admin-session";
import { PNG } from "./session";

/**
 * Uji asap terhadap server sungguhan (login sendiri + object storage), tanpa sesi buatan:
 * login lewat form, unggah bukti dari browser ke object storage (presigned PUT), admin membuka bukti & menerima.
 * Hanya jalan kalau E2E_REAL=1. Butuh E2E_BUYER_EMAIL, E2E_ADMIN_EMAIL, E2E_PASSWORD (akun demo hasil seed), E2E_ADMIN_URL.
 * Membuat satu pesanan sungguhan — jalankan di lingkungan uji coba, bukan produksi.
 */
test.skip(!process.env.E2E_REAL, "Set E2E_REAL=1 untuk menguji server sungguhan.");
test.skip(({ isMobile }) => isMobile, "Cukup desktop.");

const H = { "X-Requested-With": "fetch" };

test("login asli → checkout → unggah bukti ke storage → admin login → lihat bukti → terima", async ({ page, browser }) => {
  const pw = process.env.E2E_PASSWORD!;
  await page.goto("/masuk");
  await page.getByLabel("Nomor WhatsApp atau email").fill(process.env.E2E_BUYER_EMAIL!);
  await page.getByLabel("Kata sandi", { exact: true }).fill(pw);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/masuk"));

  // Keranjang + pesanan lewat API (sesi dari cookie login asli).
  const prods = await (await page.request.get("/api/v1/products?limit=20")).json();
  const p = (prods.items ?? prods).find((x: { stock: number; status?: string }) => x.stock > 2);
  expect((await page.request.put("/api/v1/cart", { headers: H, data: { items: [{ product_id: p.id, qty: 1 }] } })).ok()).toBeTruthy();
  await page.goto("/checkout");
  await page.getByRole("button", { name: /Buat pesanan/ }).locator("visible=true").first().click();
  await page.waitForURL(/\/bayar\/ORD-\d{6}-\d{4}$/);
  const orderNo = page.url().split("/").pop()!;

  // Unggah dari browser langsung ke object storage.
  const put = page.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("X-Amz-Signature"));
  await page.locator('input[type="file"]').setInputFiles({ name: "bukti-asli.png", mimeType: "image/png", buffer: PNG });
  expect((await put).status()).toBe(200);
  await expect(page.getByText(/bukti-asli\.png/).locator("visible=true").first()).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Bank pengirim").selectOption("BCA");
  await page.getByRole("button", { name: /Kirim bukti transfer/ }).click();
  await page.waitForURL(`**/bayar/${orderNo}/status`);

  // Admin: login asli, bukti tampil (presigned GET dari bucket private), terima.
  const ctx = await browser.newContext({ baseURL: ADMIN_ORIGIN, viewport: { width: 1440, height: 900 } });
  const ap = await ctx.newPage();
  await ap.goto(adminPath("/login"));
  await ap.getByLabel("Email admin").fill(process.env.E2E_ADMIN_EMAIL!);
  await ap.getByLabel("Kata sandi", { exact: true }).fill(pw);
  await ap.getByRole("button", { name: "Masuk ke panel admin" }).click();
  await ap.waitForURL((u) => !u.pathname.startsWith(adminPath("/login")));
  await ap.goto(adminPath(`/verifikasi/${orderNo}`));
  const img = ap.locator('img[src*="frosmart-private"]').first();
  // Bukti tes berukuran 1×1 px, jadi cek bahwa gambar benar-benar termuat (bukan sekadar terlihat).
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0), { timeout: 20_000 }).toBe(true);
  await ap.getByLabel(/sudah masuk di mutasi rekening/).locator("visible=true").first().check();
  await ap.getByRole("button", { name: "Terima pembayaran" }).locator("visible=true").first().click();
  const dlg = ap.getByRole("dialog");
  await dlg.getByLabel("Saya sudah cek mutasi rekening").check();
  await dlg.getByRole("button", { name: "Ya, terima" }).click();
  await expect(dlg).toBeHidden();

  // Bukti pembeli tidak bisa dibuka tanpa tanda tangan (bucket privat). Dilewati kalau storage tiruan
  // (mis. s3mock) tidak memeriksa izin: E2E_STORAGE_NO_AUTH=1.
  const pay = await (await page.request.get(`/api/v1/orders/${orderNo}/payment`)).json();
  if (pay.proof?.url && !process.env.E2E_STORAGE_NO_AUTH) expect((await fetch(pay.proof.url.split("?")[0])).ok).toBeFalsy();
  // Bukti transfer tidak bisa diambil lewat rute foto publik.
  expect((await page.request.get(`/api/v1/media/frosmart-private/seed/demo/bukti-transfer-1.png`)).status()).toBe(404);
  await ctx.close();
});
