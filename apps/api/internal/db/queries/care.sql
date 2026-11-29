/* ---------- Komplain: pembeli ---------- */

-- name: ComplaintEligibleShipments :many
-- Kiriman yang boleh dilaporkan: sudah sampai (diterima/selesai) dalam batas jam komplain, belum ada komplain terbuka.
SELECT s.id, s.seq, s.status, s.delivered_at, k.name AS kitchen_name,
       EXISTS (SELECT 1 FROM complaints c WHERE c.shipment_id = s.id AND c.status IN ('baru','diproses'))::bool AS has_open
FROM shipments s JOIN kitchens k ON k.id = s.kitchen_id
WHERE s.order_id = $1 AND s.status IN ('diterima','selesai','bermasalah') AND s.delivered_at IS NOT NULL
ORDER BY s.seq;

-- name: ListOrderItemsByShipment :many
SELECT oi.id, oi.shipment_id, oi.product_name, oi.qty, oi.unit_price FROM order_items oi WHERE oi.order_id = $1 ORDER BY oi.position;

-- name: NextComplaintSeq :one
SELECT nextval('complaint_no_seq')::bigint;

-- name: CreateComplaint :one
INSERT INTO complaints (complaint_no, order_id, shipment_id, user_id, category, message, temp_reported_c, affected_item_ids, due_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id;

-- name: AddComplaintPhoto :exec
INSERT INTO complaint_photos (complaint_id, upload_id) VALUES ($1, $2);

-- name: SetShipmentStatus :exec
UPDATE shipments SET status = $2, updated_at = now(), version = version + 1 WHERE id = $1;

-- name: ListOrderComplaints :many
SELECT c.complaint_no, c.status, c.category, c.decision, c.created_at, c.refund_amount, s.seq,
       coalesce((SELECT r.status FROM refunds r WHERE r.complaint_id = c.id ORDER BY r.created_at DESC LIMIT 1), '')::text AS refund_status
FROM complaints c JOIN shipments s ON s.id = c.shipment_id
WHERE c.order_id = $1 ORDER BY c.created_at DESC;

/* ---------- Komplain: admin ---------- */

-- name: AdminListComplaints :many
SELECT c.id, c.complaint_no, c.status, c.category, c.due_at, c.created_at, c.decision, c.cause,
       o.order_no, u.name AS buyer_name,
       coalesce((SELECT string_agg(split_part(oi.product_name, ' ', 1), ', ') FROM order_items oi WHERE oi.id = ANY(c.affected_item_ids)),
                (SELECT split_part(min(oi.product_name), ' ', 1) FROM order_items oi WHERE oi.shipment_id = c.shipment_id), '')::text AS products,
       coalesce((SELECT r.status FROM refunds r WHERE r.complaint_id = c.id ORDER BY r.created_at DESC LIMIT 1), '')::text AS refund_status
FROM complaints c JOIN orders o ON o.id = c.order_id JOIN users u ON u.id = c.user_id
WHERE c.status = sqlc.arg(status)
  AND (sqlc.arg(q)::text = '' OR c.complaint_no ILIKE '%' || sqlc.arg(q) || '%' OR o.order_no ILIKE '%' || sqlc.arg(q) || '%' OR u.name ILIKE '%' || sqlc.arg(q) || '%')
  AND (sqlc.arg(cause)::text = '' OR c.cause = sqlc.arg(cause))
ORDER BY CASE WHEN c.status IN ('baru','diproses') THEN c.due_at END ASC, c.created_at DESC
LIMIT 100;

-- name: AdminComplaintCounts :one
SELECT count(*) FILTER (WHERE status = 'baru')::int AS baru, count(*) FILTER (WHERE status = 'diproses')::int AS diproses
FROM complaints;

-- name: GetComplaintAdmin :one
SELECT c.*, o.order_no, o.address_snapshot, u.name AS buyer_name, u.phone AS buyer_phone,
       u.refund_bank_name, u.refund_account_no, u.refund_account_name,
       s.seq, s.courier_name, s.courier_phone, s.shipped_at, s.delivered_at, s.duration_minutes, s.ice_gel_packs, s.kitchen_id,
       k.name AS kitchen_name, da.name AS decided_by_name
FROM complaints c
JOIN orders o ON o.id = c.order_id JOIN users u ON u.id = c.user_id
JOIN shipments s ON s.id = c.shipment_id JOIN kitchens k ON k.id = s.kitchen_id
LEFT JOIN admins da ON da.id = c.decided_by
WHERE c.complaint_no = $1;

-- name: LockComplaint :one
SELECT * FROM complaints WHERE id = $1 FOR UPDATE;

-- name: ListComplaintPhotos :many
SELECT u.id, u.bucket, u.object_key FROM complaint_photos p JOIN uploads u ON u.id = p.upload_id WHERE p.complaint_id = $1 ORDER BY p.id;

-- name: ListShipmentTemps :many
SELECT stage, temp_c::float8 AS temp_c, at FROM shipment_temp_logs WHERE shipment_id = $1 ORDER BY at;

-- name: DecideComplaint :exec
UPDATE complaints SET status = $2, decision = $3, liable_party = $4, cause = $5, decision_note = $6, reply_message = $7,
       refund_amount = $8, decided_by = $9, decided_at = now(), closed_at = CASE WHEN $2 IN ('selesai','ditolak') THEN now() ELSE closed_at END
WHERE id = $1;

-- name: CloseComplaint :exec
UPDATE complaints SET status = 'selesai', closed_at = now() WHERE id = $1;

-- name: ReopenComplaint :exec
UPDATE complaints SET status = 'diproses', closed_at = NULL WHERE id = $1;

-- name: GetComplaintRefund :one
SELECT * FROM refunds WHERE complaint_id = $1 ORDER BY created_at DESC LIMIT 1;

/* ---------- Refund ---------- */

-- name: AdminListCancelRefunds :many
-- Refund dari pembatalan pesanan (tanpa komplain).
SELECT r.id, r.amount, r.status, r.created_at, r.liable_party, o.order_no, u.name AS buyer_name, o.cancelled_reason
FROM refunds r JOIN orders o ON o.id = r.order_id JOIN users u ON u.id = o.user_id
WHERE r.complaint_id IS NULL AND r.status = sqlc.arg(status)
ORDER BY r.created_at DESC LIMIT 100;

-- name: GetRefundAdmin :one
SELECT r.*, o.order_no, o.user_id, u.name AS buyer_name, u.phone AS buyer_phone
FROM refunds r JOIN orders o ON o.id = r.order_id JOIN users u ON u.id = o.user_id WHERE r.id = $1;

-- name: LockRefund :one
SELECT * FROM refunds WHERE id = $1 FOR UPDATE;

-- name: MarkRefundTransferred :exec
UPDATE refunds SET status = 'ditransfer', amount = $2, from_bank_account_id = $3, proof_upload_id = $4, mutation_checked = true,
       transferred_by = $5, transferred_at = now()
WHERE id = $1;

/* ---------- Pembeli (admin) ---------- */

-- name: AdminListBuyers :many
SELECT u.id, u.name, u.phone, u.email, u.status, u.blocked_reason, u.created_at,
       coalesce((SELECT c.name FROM addresses a JOIN cities c ON c.id = a.city_id WHERE a.user_id = u.id ORDER BY a.is_default DESC, a.created_at LIMIT 1), '')::text AS city,
       (SELECT count(*) FROM orders o WHERE o.user_id = u.id)::int AS orders,
       (SELECT coalesce(sum(o.total_transfer), 0) FROM orders o WHERE o.user_id = u.id AND o.payment_status = 'dibayar')::bigint AS spent,
       coalesce((SELECT max(o.created_at) FROM orders o WHERE o.user_id = u.id), 'epoch'::timestamptz)::timestamptz AS last_order,
       (SELECT count(*) FROM orders o WHERE o.user_id = u.id AND o.payment_status IN ('kadaluarsa','dibatalkan'))::int AS cancelled,
       EXISTS (SELECT 1 FROM complaints c WHERE c.user_id = u.id AND c.status IN ('baru','diproses'))::bool AS open_complaint
FROM users u
WHERE u.status <> 'dihapus'
  AND (sqlc.arg(q)::text = '' OR u.name ILIKE '%' || sqlc.arg(q) || '%' OR u.phone LIKE '%' || regexp_replace(sqlc.arg(q), '^0', '') || '%'
       OR coalesce(u.email::text, '') ILIKE '%' || sqlc.arg(q) || '%')
  AND (sqlc.arg(status)::text = '' OR (sqlc.arg(status) = 'diblokir' AND u.status = 'diblokir') OR (sqlc.arg(status) = 'aktif' AND u.status = 'aktif')
       OR (sqlc.arg(status) = 'komplain' AND EXISTS (SELECT 1 FROM complaints c WHERE c.user_id = u.id AND c.status IN ('baru','diproses'))))
ORDER BY CASE WHEN sqlc.arg(sort)::text = 'belanja' THEN (SELECT coalesce(sum(o.total_transfer), 0) FROM orders o WHERE o.user_id = u.id AND o.payment_status = 'dibayar') END DESC NULLS LAST,
         coalesce((SELECT max(o.created_at) FROM orders o WHERE o.user_id = u.id), u.created_at) DESC
LIMIT 200;

-- name: AdminBuyerDetail :one
SELECT u.*,
       (SELECT count(*) FROM addresses a WHERE a.user_id = u.id)::int AS address_count,
       coalesce((SELECT c.name FROM addresses a JOIN cities c ON c.id = a.city_id WHERE a.user_id = u.id AND a.is_default LIMIT 1), '')::text AS default_city,
       (SELECT count(*) FROM orders o WHERE o.user_id = u.id)::int AS orders,
       (SELECT count(*) FROM orders o WHERE o.user_id = u.id AND o.payment_status = 'kadaluarsa')::int AS expired,
       (SELECT count(*) FROM orders o WHERE o.user_id = u.id AND o.payment_status = 'dibatalkan')::int AS cancelled,
       (SELECT count(*) FROM complaints c WHERE c.user_id = u.id)::int AS complaints,
       coalesce((SELECT avg(extract(epoch FROM pp.created_at - o.created_at)) / 60 FROM payment_proofs pp JOIN orders o ON o.id = pp.order_id
                 WHERE o.user_id = u.id AND pp.status <> 'diganti'), 0)::float8 AS avg_pay_minutes
FROM users u WHERE u.id = $1;

-- name: AdminBuyerRecentOrders :many
SELECT o.order_no, o.payment_status, o.total_transfer, o.created_at,
       array(SELECT s.status FROM shipments s WHERE s.order_id = o.id ORDER BY s.seq)::text[] AS ship_statuses
FROM orders o WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 5;

-- name: UpdateBuyerNote :exec
UPDATE users SET admin_note = $2, updated_at = now() WHERE id = $1;

-- name: SetBuyerBlocked :exec
UPDATE users SET status = $2, blocked_reason = $3, updated_at = now() WHERE id = $1 AND status <> 'dihapus';

/* ---------- Ulasan (admin) ---------- */

-- name: AdminListReviews :many
SELECT r.id, r.rating, r.tags, r.body, r.photo_upload_ids, r.status, r.flag_reason, r.admin_reply, r.created_at,
       u.name AS user_name, p.name AS product_name, k.name AS kitchen_name,
       coalesce((SELECT up.bucket || '|' || up.object_key FROM product_images pi JOIN uploads up ON up.id = pi.upload_id
                 WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1), '')::text AS product_image
FROM reviews r JOIN users u ON u.id = r.user_id JOIN products p ON p.id = r.product_id JOIN kitchens k ON k.id = p.kitchen_id
WHERE r.status = sqlc.arg(status)
  AND (sqlc.arg(rating)::int = 0 OR r.rating = sqlc.arg(rating))
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR p.kitchen_id = sqlc.narg(kitchen_id))
ORDER BY r.created_at DESC LIMIT 100;

-- name: AdminReviewCounts :one
SELECT count(*) FILTER (WHERE status = 'tinjau')::int AS tinjau, count(*) FILTER (WHERE status = 'tayang')::int AS tayang,
       count(*) FILTER (WHERE status = 'disembunyikan')::int AS disembunyikan FROM reviews;

-- name: GetUploadsByIDs :many
SELECT id, bucket, object_key FROM uploads WHERE id = ANY(sqlc.arg(ids)::uuid[]);

-- name: SetReviewStatus :one
UPDATE reviews SET status = $2, moderated_by = $3, moderated_at = now(), updated_at = now() WHERE id = $1 RETURNING product_id;

-- name: ReplyReview :exec
UPDATE reviews SET admin_reply = $2, replied_by = $3, replied_at = now(), updated_at = now() WHERE id = $1;

-- name: RecomputeProductRating :exec
UPDATE products p SET rating_avg = coalesce((SELECT round(avg(r.rating)::numeric, 1) FROM reviews r WHERE r.product_id = p.id AND r.status = 'tayang'), 0),
       rating_count = (SELECT count(*) FROM reviews r WHERE r.product_id = p.id AND r.status = 'tayang')
WHERE p.id = $1;
