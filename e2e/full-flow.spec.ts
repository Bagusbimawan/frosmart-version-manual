import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_ORIGIN, adminApi, adminCookies, adminPath, loginAsAdmin, upload } from "./admin-session";
import { loginAsBuyer } from "./session";

const DIMSUM = "33333333-0000-4000-8000-000000000001";
const BAKSO = "33333333-0000-4000-8000-000000000002";
const H = { "X-Requested-With": "fetch" };

/** Pesanan baru lewat API pembeli + bukti transfer. Mengembalikan nomor pesanan. */
async function orderWithProof(page: Page): Promise<string> {
  const api = page.request;
  expect((await api.put("/api/v1/cart", { headers: H, data: { items: [{ product_id: DIMSUM, qty: 1 }, { product_id: BAKSO, qty: 1 }] } })).ok()).toBeTruthy();
  const addrs = await (await api.get("/api/v1/me/addresses")).json();
  const addr = (addrs.items ?? addrs).find((a: { is_default: boolean }) => a.is_default) ?? (addrs.items ?? addrs)[0];
  const quote = await (await api.post("/api/v1/checkout/quote", { headers: H, data: { address_id: addr.id } })).json();
  const created = await api.post("/api/v1/orders", { headers: H, data: { address_id: addr.id, expected_total: quote.total } });
  expect(created.status(), await created.text()).toBe(201);
  const { order_no } = await created.json();
  const pay = await (await api.get(`/api/v1/orders/${order_no}/payment`)).json();
  const buyerApi = { post: (u: string, o: { data: unknown }) => api.post(`/api/v1/${u}`, { headers: H, ...o }) } as unknown as APIRequestContext;
  const uploadId = await upload(buyerApi, "", "payment_proof");
  const proof = await api.post(`/api/v1/orders/${order_no}/payment-proofs`, { headers: H, data: { upload_id: uploadId, sender_bank: "BCA", sender_name: "Rina Marlina", amount: pay.total_transfer } });
  expect(proof.ok(), await proof.text()).toBeTruthy();
  return order_no;
}

async function ship(admin: APIRequestContext, orderNo: string, status: "dikirim" | "diterima") {
  const d = await (await admin.get(`orders/${orderNo}`)).json();
  for (const s of d.shipments) {
    const r = await admin.patch(`orders/${orderNo}/shipments/${s.seq}`, {
      data: { version: s.version, status, method: "mitra_logistik", tracking_no: `E2E-${orderNo.slice(-4)}-${s.seq}`, courier_name: "Kurir Tes", courier_phone: "081200000000", temps: { jemput: -19.5 } },
    });
    expect(r.ok(), await r.text()).toBeTruthy();
  }
}

test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => isMobile, "Alur lintas aplikasi cukup diuji sekali (desktop).");

test("beli → bukti → admin terima → admin isi resi → pembeli konfirmasi diterima → selesai", async ({ page, context, baseURL, browser }) => {
  await loginAsBuyer(context, baseURL!);
  const orderNo = await orderWithProof(page);

  // Admin: verifikasi lewat UI, dengan dialog konfirmasi.
  const cookies = await adminCookies();
  const adminCtx = await browser.newContext({ baseURL: ADMIN_ORIGIN, viewport: { width: 1440, height: 900 } });
  await loginAsAdmin(adminCtx, cookies);
  const ap = await adminCtx.newPage();
  await ap.goto(adminPath(`/verifikasi/${orderNo}`));
  await ap.getByLabel(/sudah masuk di mutasi rekening/).locator("visible=true").first().check();
  await ap.getByRole("button", { name: "Terima pembayaran" }).locator("visible=true").first().click();
  const dlg = ap.getByRole("dialog");
  await dlg.getByLabel("Saya sudah cek mutasi rekening").check();
  await dlg.getByRole("button", { name: "Ya, terima" }).click();
  await expect(dlg).toBeHidden();

  // Pembeli melihat status dibayar.
  await page.goto(`/pesanan/${orderNo}`);
  await expect(page.getByText(/Dikemas|Pembayaran diterima/).locator("visible=true").first()).toBeVisible();

  // Admin mengisi resi, kurir, suhu → dikirim (API panel admin), lalu cek di detail pesanan admin.
  const admin = await adminApi(cookies);
  await ship(admin, orderNo, "dikirim");
  await ap.goto(adminPath(`/pesanan/${orderNo}`));
  await expect(ap.getByText(`E2E-${orderNo.slice(-4)}-1`).locator("visible=true").first()).toBeVisible();

  // Pembeli konfirmasi diterima lewat UI.
  await page.goto(`/pesanan/${orderNo}`);
  await expect(page.getByText(`E2E-${orderNo.slice(-4)}-1`).locator("visible=true").first()).toBeVisible();
  await page.getByRole("link", { name: "Lacak pengiriman" }).locator("visible=true").first().click();
  await page.waitForURL(`**/pesanan/${orderNo}/lacak`);
  await page.getByRole("button", { name: /^Pesanan diterima/ }).locator("visible=true").first().click();
  let d = page.getByRole("dialog");
  await d.getByLabel("Produk masih beku dan jumlahnya sesuai").check();
  await d.getByRole("button", { name: "Ya, sudah diterima" }).click();
  await expect(d).toBeHidden();

  // Semua kiriman sampai → "Pesanan diterima, sesuai" menyelesaikan pesanan.
  await page.goto(`/pesanan/${orderNo}`);
  const done = page.getByRole("button", { name: /Pesanan diterima, sesuai/ }).locator("visible=true").first();
  if (await done.isVisible()) {
    await done.click();
    d = page.getByRole("dialog");
    await d.getByLabel("Produk masih beku dan jumlahnya sesuai").check();
    await d.getByRole("button", { name: "Ya, sudah diterima" }).click();
    await expect(d).toBeHidden();
    await page.reload();
  }
  await expect(page.getByText("Selesai", { exact: true }).locator("visible=true").first()).toBeVisible();
  await admin.dispose();
  await adminCtx.close();
});

test("komplain produk mencair → admin putuskan refund → transfer refund dengan bukti", async ({ page, context, baseURL }) => {
  await loginAsBuyer(context, baseURL!);
  const orderNo = await orderWithProof(page);
  const cookies = await adminCookies();
  const admin = await adminApi(cookies);

  const v = await (await admin.get(`verifications/${orderNo}`)).json();
  const proofId = v.proof?.id ?? v.id;
  expect((await admin.post(`payment-proofs/${proofId}/accept`, { data: { mutation_checked: true } })).ok()).toBeTruthy();
  await ship(admin, orderNo, "dikirim");
  expect((await page.request.post(`/api/v1/orders/${orderNo}/shipments/1/received`, { headers: H })).ok()).toBeTruthy();

  // Pembeli melapor lewat form (UI), dengan foto.
  const form = await (await page.request.get(`/api/v1/orders/${orderNo}/complaint-form`)).json();
  const ship1 = form.shipments?.[0] ?? form.items?.[0];
  const photo = await upload({ post: (u: string, o: { data: unknown }) => page.request.post(`/api/v1/${u}`, { headers: H, ...o }) } as unknown as APIRequestContext, "", "complaint_photo");
  const c = await page.request.post(`/api/v1/orders/${orderNo}/complaints`, {
    headers: H, data: { shipment_seq: 1, category: "Produk mencair saat tiba", message: "Dimsum sudah lembek waktu kotak dibuka.", temp_reported: 2.5, item_ids: ship1.items.map((i: { id: string }) => i.id), photo_upload_ids: [photo] },
  });
  expect(c.status(), await c.text()).toBe(201);
  const { complaint_no } = await c.json();

  // Admin memutuskan refund penuh yang ditanggung dapur, lalu transfer dengan bukti.
  const dec = await admin.post(`complaints/${complaint_no}/decide`, { data: { decision: "refund_penuh", liable_party: "dapur", cause: "Ice gel kurang", message: "Mohon maaf, dana dikembalikan penuh." } });
  expect(dec.ok(), await dec.text()).toBeTruthy();
  const { refund_id } = await dec.json();
  const detail = await (await admin.get(`complaints/${complaint_no}`)).json();
  const amount = detail.refund?.amount ?? detail.complaint?.refund_amount;
  const refProof = await upload(admin, "", "refund_proof");
  const tr = await admin.post(`refunds/${refund_id}/transfer`, { data: { amount, from_bank_id: detail.banks[0].id, proof_upload_id: refProof, mutation_checked: true } });
  expect(tr.ok(), await tr.text()).toBeTruthy();

  // Pembeli melihat refund di detail pesanan.
  await page.goto(`/pesanan/${orderNo}`);
  await expect(page.getByText(complaint_no).locator("visible=true").first()).toBeVisible();
  await expect(page.getByText(/Refund/).locator("visible=true").first()).toBeVisible();
  await admin.dispose();
});
