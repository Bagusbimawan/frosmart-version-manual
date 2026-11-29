import { expect, test } from "@playwright/test";
import { PNG, loginAsBuyer } from "./session";

const DIMSUM = "33333333-0000-4000-8000-000000000001";
const BAKSO = "33333333-0000-4000-8000-000000000002";

test("belanja → keranjang → checkout → transfer → unggah bukti → menunggu verifikasi", async ({ page, context, baseURL, isMobile }) => {
  await loginAsBuyer(context, baseURL!);

  // Keranjang server disiapkan lewat API (sama seperti hasil "+ Keranjang").
  const put = await page.request.put("/api/v1/cart", {
    headers: { "X-Requested-With": "fetch" },
    data: { items: [{ product_id: DIMSUM, qty: 2 }, { product_id: BAKSO, qty: 1 }] },
  });
  expect(put.ok()).toBeTruthy();

  // P0 Keranjang
  await page.goto("/keranjang");
  await expect(page.getByRole("link", { name: "Dimsum Ayam Isi 20" })).toBeVisible();
  await page.getByRole("button", { name: isMobile ? /^Checkout \(3\)/ : "Lanjut ke checkout" }).click();

  // P1 Checkout: ongkir per kiriman, hanya transfer bank
  await page.waitForURL("**/checkout");
  await expect(page.getByText("Transfer bank", { exact: true })).toBeVisible();
  await expect(page.getByText(/Pengiriman berpendingin/).first()).toBeVisible();
  await page.getByRole("button", { name: isMobile ? "Buat pesanan" : /Buat pesanan & lihat cara transfer/ }).click();

  // P2 Transfer + unggah bukti
  await page.waitForURL(/\/bayar\/ORD-\d{6}-\d{4}$/);
  const orderNo = page.url().split("/").pop()!;
  await expect(page.getByText("Transfer tepat sampai 3 digit terakhir", { exact: true })).toBeVisible();
  await expect(page.getByRole("timer")).toBeVisible();

  await page.locator('input[type="file"]').setInputFiles({ name: "bukti-transfer.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByText(/bukti-transfer\.png/).locator("visible=true").first()).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Bank pengirim").selectOption("BCA");
  await expect(page.getByLabel("Nama pemilik rekening pengirim")).toHaveValue("Rina Marlina");
  await page.getByRole("button", { name: /Kirim bukti transfer/ }).click();

  // P3 Menunggu verifikasi
  await page.waitForURL(`**/bayar/${orderNo}/status`);
  await expect(page.getByRole("heading", { name: "Bukti transfermu sedang dicek." })).toBeVisible();
  await expect(page.getByText("Menunggu verifikasi").locator("visible=true").first()).toBeVisible();
});

test("nomor pesanan yang tidak ada atau milik orang lain → 404", async ({ page, context, baseURL }) => {
  await loginAsBuyer(context, baseURL!);
  const res = await page.goto("/bayar/ORD-000101-9999");
  expect(res?.status()).toBe(404);
});
