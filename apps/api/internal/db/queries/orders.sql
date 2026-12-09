-- name: GetRate :one
SELECT r.price, r.duration_minutes
FROM shipping_rates r
WHERE r.origin_city_id = $1 AND r.dest_city_id = $2;

-- name: ListHolidaysFrom :many
SELECT day, coalesce(end_day, day)::date AS end_day, kitchen_id FROM holidays WHERE coalesce(end_day, day) >= $1 ORDER BY day LIMIT 100;

-- name: ListActiveBanks :many
SELECT id, bank, account_no, account_name FROM bank_accounts WHERE active ORDER BY sort_order, id;

-- name: NextOrderSeq :one
SELECT nextval('order_no_seq')::bigint;

-- name: CreateOrder :one
INSERT INTO orders (order_no, user_id, address_snapshot, subtotal, shipping_total, unique_code, total_transfer, pay_deadline)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING id, order_no, created_at;

-- name: CreateShipment :one
INSERT INTO shipments (order_id, kitchen_id, seq, shipping_charged, ship_weight_grams, duration_minutes, ice_gel_packs)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING id;

-- name: CreateOrderItem :exec
-- unit_cost = harga distributor produk saat ini (snapshot untuk pencairan dapur).
-- preorder_days terisi = item pre-order (tidak mengurangi stok).
INSERT INTO order_items (order_id, shipment_id, product_id, product_name, product_image_key, variant_label, unit_price, qty, ship_weight_grams, position, unit_cost, preorder_days)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, (SELECT p.distributor_price FROM products p WHERE p.id = $3), sqlc.narg(preorder_days));

-- name: DecrementStock :one
UPDATE products SET stock = stock - sqlc.arg(qty)::int, updated_at = now() WHERE id = sqlc.arg(id)
RETURNING kitchen_id, name, stock, stock + sqlc.arg(qty)::int AS stock_before;

-- name: MarkShipmentPreorder :exec
UPDATE shipments SET production_status = 'menunggu' WHERE id = $1;

-- name: RestoreOrderStock :exec
UPDATE products p SET stock = p.stock + x.qty, updated_at = now()
FROM (SELECT product_id, sum(qty)::int AS qty FROM order_items WHERE order_id = $1 AND preorder_days IS NULL GROUP BY product_id) x
WHERE p.id = x.product_id;

-- name: AddOrderEvent :one
INSERT INTO order_events (order_id, shipment_id, actor_type, actor_id, type, message)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING id;

-- name: AddNotification :exec
INSERT INTO notifications (user_id, order_event_id, kind, title, body, link)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: GetOrderForUser :one
SELECT * FROM orders WHERE order_no = $1 AND user_id = $2;

-- name: GetOrderForUpdate :one
SELECT * FROM orders WHERE order_no = $1 AND user_id = $2 FOR UPDATE;

-- name: ListOrderItems :many
SELECT oi.id, oi.shipment_id, oi.product_id, oi.product_name, oi.variant_label, oi.unit_price, oi.qty,
       p.slug AS product_slug,
       coalesce(oi.product_image_key,
         (SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
          WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM order_items oi JOIN products p ON p.id = oi.product_id JOIN shipments s ON s.id = oi.shipment_id
WHERE oi.order_id = $1
ORDER BY s.seq, oi.position, oi.product_name;

-- name: ListOrderShipments :many
SELECT s.id, s.seq, s.status, s.shipping_charged, s.kitchen_id, k.name AS kitchen_name, k.slug AS kitchen_slug, ci.name AS kitchen_city
FROM shipments s JOIN kitchens k ON k.id = s.kitchen_id JOIN cities ci ON ci.id = k.city_id
WHERE s.order_id = $1
ORDER BY s.seq;

-- name: ListOrderEvents :many
SELECT id, type, actor_type, message, at FROM order_events WHERE order_id = $1 ORDER BY at, id;

-- name: ListOrderProofs :many
SELECT pp.id, pp.upload_id, pp.sender_bank, pp.sender_name, pp.amount_claimed, pp.status,
       pp.reject_reason, pp.reject_note, pp.created_at, pp.reviewed_at, u.mime, u.object_key
FROM payment_proofs pp JOIN uploads u ON u.id = pp.upload_id
WHERE pp.order_id = $1
ORDER BY pp.created_at DESC;

-- name: SupersedeProofs :exec
UPDATE payment_proofs SET status = 'diganti' WHERE order_id = $1 AND status = 'menunggu';

-- name: CreatePaymentProof :one
INSERT INTO payment_proofs (order_id, upload_id, sender_bank, sender_name, amount_claimed, dest_bank_account_id)
VALUES ($1, $2, $3, $4, $5, (SELECT ba.id FROM bank_accounts ba WHERE ba.id = sqlc.narg(dest_bank_account_id)::bigint AND ba.active))
RETURNING id, created_at;

-- name: SetPaymentStatus :exec
UPDATE orders SET payment_status = $2, updated_at = now() WHERE id = $1;

-- name: ProofUploadUsed :one
SELECT EXISTS (SELECT 1 FROM payment_proofs WHERE upload_id = $1)::bool;

-- name: LockExpiredOrders :many
-- Pesanan belum dibayar yang lewat batas transfer. Bukti yang sedang dicek admin tidak ikut kadaluarsa.
SELECT id, user_id, order_no FROM orders
WHERE payment_status IN ('menunggu_pembayaran','bukti_ditolak') AND pay_deadline < $1
ORDER BY pay_deadline
LIMIT 100
FOR UPDATE SKIP LOCKED;

-- name: ExpireOrder :exec
UPDATE orders SET payment_status = 'kadaluarsa', cancelled_reason = 'Lewat batas transfer',
       cancelled_by_type = 'sistem', updated_at = now()
WHERE id = $1;

-- name: CancelOrderShipments :exec
UPDATE shipments SET status = 'dibatalkan', updated_at = now(), version = version + 1
WHERE order_id = $1 AND status <> 'dibatalkan';

-- name: LockCart :one
-- Kunci keranjang pembeli di awal checkout: checkout dari pembeli yang sama berjalan satu per satu.
INSERT INTO carts (user_id) VALUES ($1)
ON CONFLICT (user_id) DO UPDATE SET updated_at = now()
RETURNING id;

-- name: GetOrderByRequestKey :one
SELECT o.order_no FROM order_requests r JOIN orders o ON o.id = r.order_id
WHERE r.user_id = $1 AND r.key = $2;

-- name: SaveOrderRequestKey :exec
INSERT INTO order_requests (user_id, key, order_id) VALUES ($1, $2, $3);

-- name: DeleteOldOrderRequestKeys :exec
DELETE FROM order_requests WHERE created_at < $1;
