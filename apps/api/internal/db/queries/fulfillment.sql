/* ---------- Admin: daftar kiriman ---------- */

-- name: AdminShipmentList :many
SELECT s.id, s.seq, s.status, s.pickup_at, s.tracking_no, s.shipping_charged, s.updated_at, s.kitchen_ready_at,
       coalesce(CASE WHEN s.kitchen_issue_resolved_at IS NULL THEN s.kitchen_issue END, '')::text AS kitchen_issue, s.production_status,
       o.order_no, o.payment_status, coalesce(o.paid_at, o.created_at)::timestamptz AS paid_at,
       (SELECT count(*) FROM shipments s2 WHERE s2.order_id = o.id)::int AS ship_count,
       k.id AS kitchen_id, k.name AS kitchen_name, kc.name AS kitchen_city,
       u.name AS buyer_name, coalesce(o.address_snapshot->>'city', '')::text AS dest_city,
       (SELECT coalesce(sum(oi.qty), 0) FROM order_items oi WHERE oi.shipment_id = s.id)::int AS item_count,
       coalesce((SELECT ps.pickup_at::text FROM pickup_schedules ps WHERE ps.kitchen_id = k.id AND ps.weekday = sqlc.arg(weekday)::smallint), '')::text AS slot_time
FROM shipments s
JOIN orders o ON o.id = s.order_id
JOIN kitchens k ON k.id = s.kitchen_id
JOIN cities kc ON kc.id = k.city_id
JOIN users u ON u.id = o.user_id
WHERE (o.payment_status = 'dibayar' OR (s.status = 'dibatalkan' AND o.paid_at IS NOT NULL))
  AND CASE sqlc.arg(tab)::text
        WHEN 'perlu_kurir' THEN s.status = 'menunggu_jadwal'
        WHEN 'dikemas' THEN s.status = 'dikemas'
        WHEN 'dikirim' THEN s.status IN ('dikirim','bermasalah')
        WHEN 'diterima' THEN s.status = 'diterima'
        WHEN 'selesai' THEN s.status = 'selesai'
        ELSE s.status = 'dibatalkan' END
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR s.kitchen_id = sqlc.narg(kitchen_id))
  AND (sqlc.arg(q)::text = '' OR o.order_no ILIKE '%' || sqlc.arg(q) || '%' OR u.name ILIKE '%' || sqlc.arg(q) || '%'
       OR coalesce(s.tracking_no, '') ILIKE '%' || sqlc.arg(q) || '%')
  AND (NOT sqlc.arg(only_day)::bool
       OR (s.pickup_at IS NOT NULL AND (s.pickup_at AT TIME ZONE 'Asia/Jakarta')::date = sqlc.arg(day)::date)
       OR (s.pickup_at IS NULL AND EXISTS (SELECT 1 FROM pickup_schedules ps WHERE ps.kitchen_id = k.id AND ps.weekday = sqlc.arg(weekday)::smallint)))
ORDER BY
  CASE WHEN sqlc.arg(sort)::text = 'terlama' THEN coalesce(o.paid_at, o.created_at) END ASC,
  coalesce(s.pickup_at::time::text, (SELECT ps.pickup_at::text FROM pickup_schedules ps WHERE ps.kitchen_id = k.id AND ps.weekday = sqlc.arg(weekday)::smallint), '99') ASC,
  o.order_no, s.seq
LIMIT 200;

-- name: AdminShipmentTabCounts :one
SELECT
  count(*) FILTER (WHERE o.payment_status = 'dibayar' AND s.status = 'menunggu_jadwal')::int AS perlu_kurir,
  count(*) FILTER (WHERE o.payment_status = 'dibayar' AND s.status = 'dikemas')::int AS dikemas,
  count(*) FILTER (WHERE o.payment_status = 'dibayar' AND s.status IN ('dikirim','bermasalah'))::int AS dikirim,
  count(*) FILTER (WHERE o.payment_status = 'dibayar' AND s.status = 'diterima')::int AS diterima
FROM shipments s JOIN orders o ON o.id = s.order_id;

-- name: GetShipmentAdmin :one
SELECT s.*, o.id AS o_id, o.order_no, o.payment_status, o.address_snapshot, o.user_id,
       k.name AS kitchen_name, kc.name AS kitchen_city, k.pic_name, k.pic_phone, k.pickup_address,
       u.name AS buyer_name, u.phone AS buyer_phone,
       (SELECT count(*) FROM shipments s2 WHERE s2.order_id = o.id)::int AS ship_count
FROM shipments s
JOIN orders o ON o.id = s.order_id
JOIN kitchens k ON k.id = s.kitchen_id
JOIN cities kc ON kc.id = k.city_id
JOIN users u ON u.id = o.user_id
WHERE o.order_no = $1 AND s.seq = $2;

-- name: LockShipment :one
SELECT * FROM shipments WHERE id = $1 FOR UPDATE;

-- name: UpdateShipment :one
UPDATE shipments SET
  status = sqlc.arg(status), method = sqlc.arg(method), tracking_no = sqlc.narg(tracking_no),
  courier_name = sqlc.narg(courier_name), courier_phone = sqlc.narg(courier_phone),
  pickup_at = sqlc.narg(pickup_at), courier_cost_actual = sqlc.narg(courier_cost_actual),
  eta = sqlc.narg(eta), eta_end = sqlc.narg(eta_end), internal_note = sqlc.arg(internal_note),
  packed_at = CASE WHEN sqlc.arg(status) IN ('dikemas','dikirim','diterima') AND packed_at IS NULL THEN now() ELSE packed_at END,
  shipped_at = CASE WHEN sqlc.arg(status) IN ('dikirim','diterima') AND shipped_at IS NULL THEN now() ELSE shipped_at END,
  delivered_at = CASE WHEN sqlc.arg(status) = 'diterima' AND delivered_at IS NULL THEN now() ELSE delivered_at END,
  delivered_by_type = CASE WHEN sqlc.arg(status) = 'diterima' AND delivered_by_type IS NULL THEN 'admin' ELSE delivered_by_type END,
  updated_at = now(), version = version + 1
WHERE id = sqlc.arg(id) AND version = sqlc.arg(version)
RETURNING version;

-- name: ListShipmentItems :many
SELECT oi.product_name, oi.qty, oi.unit_price, oi.variant_label, oi.preorder_days,
       coalesce(oi.product_image_key,
         (SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
          WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM order_items oi WHERE oi.shipment_id = $1 ORDER BY oi.position, oi.product_name;

-- name: ListTempLogsForOrder :many
SELECT t.id, t.shipment_id, t.stage, t.temp_c::float8 AS temp_c, t.at
FROM shipment_temp_logs t JOIN shipments s ON s.id = t.shipment_id
WHERE s.order_id = $1 ORDER BY t.at;

-- name: DeleteTempLog :exec
DELETE FROM shipment_temp_logs WHERE shipment_id = $1 AND stage = $2;

-- name: InsertTempLog :exec
INSERT INTO shipment_temp_logs (shipment_id, stage, temp_c, recorded_by, at) VALUES ($1, $2, $3, $4, $5);

-- name: ListPhotosForOrder :many
SELECT p.shipment_id, p.kind, p.upload_id, u.bucket, u.object_key, p.created_at
FROM shipment_photos p JOIN shipments s ON s.id = p.shipment_id JOIN uploads u ON u.id = p.upload_id
WHERE s.order_id = $1;

-- name: UpsertShipmentPhoto :exec
INSERT INTO shipment_photos (shipment_id, kind, upload_id) VALUES ($1, $2, $3)
ON CONFLICT (shipment_id, kind) DO UPDATE SET upload_id = EXCLUDED.upload_id, created_at = now();

-- name: DeleteShipmentPhoto :exec
DELETE FROM shipment_photos WHERE shipment_id = $1 AND kind = $2;

-- name: ListOrderShipmentsFull :many
SELECT s.*, k.name AS kitchen_name, k.slug AS kitchen_slug, kc.name AS kitchen_city
FROM shipments s JOIN kitchens k ON k.id = s.kitchen_id JOIN cities kc ON kc.id = k.city_id
WHERE s.order_id = $1 ORDER BY s.seq;

/* ---------- Admin: detail pesanan ---------- */

-- name: GetOrderAdmin :one
SELECT o.*, u.name AS buyer_name, u.phone AS buyer_phone, u.email AS buyer_email, u.created_at AS buyer_since,
       u.refund_bank_name, u.refund_account_no, u.refund_account_name,
       (SELECT count(*) FROM orders o2 WHERE o2.user_id = u.id)::int AS buyer_orders,
       (SELECT count(*) FROM orders o3 WHERE o3.user_id = u.id AND o3.payment_status IN ('dibatalkan','kadaluarsa'))::int AS buyer_cancelled,
       va.name AS verified_by_name
FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN admins va ON va.id = o.verified_by
WHERE o.order_no = $1;

-- name: ListOrderEventsAdmin :many
SELECT e.id, e.type, e.actor_type, e.message, e.at,
       coalesce(a.name, u.name, '')::text AS actor_name
FROM order_events e
LEFT JOIN admins a ON e.actor_type = 'admin' AND a.id = e.actor_id
LEFT JOIN users u ON e.actor_type = 'pembeli' AND u.id = e.actor_id
WHERE e.order_id = $1 ORDER BY e.at, e.id;

-- name: ListOrderNotes :many
SELECT n.id, n.body, n.created_at, a.name AS admin_name
FROM order_notes n JOIN admins a ON a.id = n.admin_id
WHERE n.order_id = $1 ORDER BY n.created_at DESC;

-- name: AddOrderNote :one
INSERT INTO order_notes (order_id, admin_id, body) VALUES ($1, $2, $3) RETURNING id, created_at;

-- name: CancelOrder :exec
UPDATE orders SET payment_status = 'dibatalkan', cancelled_reason = $2, cancelled_by_type = $3, updated_at = now() WHERE id = $1;

-- name: CreateRefund :one
INSERT INTO refunds (complaint_id, order_id, amount, liable_party, kitchen_id, to_account, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id;

-- name: ListRefundsForOrder :many
SELECT r.id, r.amount, r.status, r.liable_party, r.created_at, r.transferred_at, r.complaint_id
FROM refunds r WHERE r.order_id = $1 ORDER BY r.created_at;

/* ---------- Pembeli ---------- */

-- name: ListMyOrders :many
SELECT o.id, o.order_no, o.payment_status, o.total_transfer, o.pay_deadline, o.created_at, o.paid_at,
       o.cancelled_reason, o.cancelled_by_type, o.completed_at,
       array(SELECT s.status FROM shipments s WHERE s.order_id = o.id ORDER BY s.seq)::text[] AS ship_statuses,
       array(SELECT oi.product_name FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id WHERE oi.order_id = o.id ORDER BY s.seq, oi.position)::text[] AS names,
       array(SELECT coalesce(oi.product_image_key,
               (SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order LIMIT 1), '')
             FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id WHERE oi.order_id = o.id ORDER BY s.seq, oi.position LIMIT 2)::text[] AS images,
       (SELECT coalesce(sum(oi.qty), 0) FROM order_items oi WHERE oi.order_id = o.id)::int AS item_count,
       (SELECT count(*) FROM shipments s WHERE s.order_id = o.id)::int AS ship_count,
       coalesce((SELECT max(pp.created_at) FROM payment_proofs pp WHERE pp.order_id = o.id AND pp.status <> 'diganti'), 'epoch'::timestamptz)::timestamptz AS proof_at,
       coalesce((SELECT min(s.pickup_at) FROM shipments s WHERE s.order_id = o.id AND s.status IN ('menunggu_jadwal','dikemas')), 'epoch'::timestamptz)::timestamptz AS next_pickup,
       coalesce((SELECT max(s.delivered_at) FROM shipments s WHERE s.order_id = o.id), 'epoch'::timestamptz)::timestamptz AS delivered_at,
       coalesce((SELECT t.temp_c FROM shipment_temp_logs t JOIN shipments s ON s.id = t.shipment_id
                 WHERE s.order_id = o.id AND t.stage = 'tiba' ORDER BY t.at DESC LIMIT 1), 99)::float8 AS arrival_temp
FROM orders o
WHERE o.user_id = sqlc.arg(user_id)
  AND (sqlc.arg(q)::text = '' OR o.order_no ILIKE '%' || sqlc.arg(q) || '%'
       OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.product_name ILIKE '%' || sqlc.arg(q) || '%'))
ORDER BY o.created_at DESC
LIMIT 100;

-- name: MarkShipmentReceived :execrows
UPDATE shipments SET status = 'diterima', delivered_at = now(), delivered_by_type = 'pembeli', updated_at = now(), version = version + 1
WHERE id = $1 AND status = 'dikirim';

/* ---------- Selesai otomatis ---------- */

-- name: AutoCompleteShipments :many
UPDATE shipments s SET status = 'selesai', completed_at = now(), updated_at = now(), version = version + 1
WHERE s.status = 'diterima' AND s.delivered_at < sqlc.arg(before)
  AND NOT EXISTS (SELECT 1 FROM complaints c WHERE c.shipment_id = s.id AND c.status IN ('baru','diproses'))
RETURNING s.order_id;

-- name: CompleteFinishedOrders :many
UPDATE orders o SET completed_at = now(), updated_at = now()
WHERE o.completed_at IS NULL AND o.payment_status = 'dibayar'
  AND EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.status = 'selesai')
  AND NOT EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.status NOT IN ('selesai','dibatalkan'))
RETURNING o.id, o.user_id, o.order_no;

/* ---------- Notifikasi ---------- */

-- name: ListNotifications :many
SELECT n.id, n.kind, n.title, n.body, n.link, n.read_at, n.created_at
FROM notifications n
WHERE n.user_id = sqlc.arg(user_id) AND (sqlc.arg(kind)::text = '' OR n.kind = sqlc.arg(kind))
ORDER BY n.created_at DESC
LIMIT 100;

-- name: CountUnreadNotifications :one
SELECT count(*)::int FROM notifications WHERE user_id = $1 AND read_at IS NULL;

-- name: MarkAllNotificationsRead :exec
UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL;

-- name: MarkNotificationRead :exec
UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 AND read_at IS NULL;

-- name: UpdateNotifPrefs :exec
UPDATE users SET notif_prefs = $2, updated_at = now() WHERE id = $1;

-- name: CompleteDeliveredShipments :execrows
-- Pembeli menekan "Pesanan diterima, sesuai" saat semua kiriman sudah sampai: selesai lebih awal (tanpa komplain terbuka).
UPDATE shipments s SET status = 'selesai', completed_at = now(), updated_at = now(), version = version + 1
WHERE s.order_id = $1 AND s.status = 'diterima'
  AND NOT EXISTS (SELECT 1 FROM complaints c WHERE c.shipment_id = s.id AND c.status IN ('baru','diproses'));
