-- name: GetUserByPhone :one
SELECT * FROM users WHERE phone = $1;

-- name: GetUserByEmail :one
SELECT * FROM users WHERE email = $1;

-- name: CreateUser :one
INSERT INTO users (auth_user_id, name, phone, email) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: UpdateUserProfile :one
UPDATE users SET name = $2, email = $3, refund_bank_name = $4, refund_account_no = $5, refund_account_name = $6, updated_at = now()
WHERE id = $1 RETURNING *;

-- name: TouchPasswordChanged :exec
UPDATE users SET password_changed_at = now(), updated_at = now() WHERE id = $1;

-- name: DeleteUserAccount :exec
-- Data pribadi dikosongkan; riwayat pesanan tetap (keperluan pembukuan).
UPDATE users SET status = 'dihapus', deleted_at = now(), auth_user_id = NULL, name = 'Akun dihapus',
       phone = '62000' || lpad((floor(random() * 1e9))::bigint::text, 9, '0'), email = NULL,
       refund_bank_name = NULL, refund_account_no = NULL, refund_account_name = NULL, updated_at = now()
WHERE id = $1;

-- name: OrderTabCounts :one
SELECT
  count(*) FILTER (WHERE payment_status IN ('menunggu_pembayaran','bukti_ditolak'))::int AS belum_bayar,
  count(*) FILTER (WHERE payment_status = 'menunggu_verifikasi')::int AS dicek_admin,
  count(*) FILTER (WHERE payment_status = 'dibayar' AND completed_at IS NULL AND EXISTS (
      SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.status IN ('dikirim','diterima')))::int AS dikirim
FROM orders o WHERE o.user_id = $1;

-- name: ListAddresses :many
SELECT a.*, c.name AS city, c.active AS city_active, c.in_service_area
FROM addresses a JOIN cities c ON c.id = a.city_id
WHERE a.user_id = $1 ORDER BY a.is_default DESC, a.created_at;

-- name: GetAddress :one
SELECT a.*, c.name AS city, c.active AS city_active, c.in_service_area
FROM addresses a JOIN cities c ON c.id = a.city_id
WHERE a.id = $1 AND a.user_id = $2;

-- name: CountAddresses :one
SELECT count(*)::int FROM addresses WHERE user_id = $1;

-- name: CreateAddress :one
INSERT INTO addresses (user_id, label, recipient, phone, city_id, district, postal_code, address, courier_note, is_default)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id;

-- name: UpdateAddress :execrows
UPDATE addresses SET label = $3, recipient = $4, phone = $5, city_id = $6, district = $7, postal_code = $8,
       address = $9, courier_note = $10, updated_at = now()
WHERE id = $1 AND user_id = $2;

-- name: ClearDefaultAddress :exec
UPDATE addresses SET is_default = false WHERE user_id = $1 AND is_default;

-- name: SetDefaultAddress :execrows
UPDATE addresses SET is_default = true, updated_at = now() WHERE id = $1 AND user_id = $2;

-- name: DeleteAddress :one
DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING is_default;

-- name: PromoteOldestAddress :exec
UPDATE addresses SET is_default = true
WHERE id = (SELECT a2.id FROM addresses a2 WHERE a2.user_id = @user_id::uuid ORDER BY a2.created_at, a2.id LIMIT 1);

-- name: ListPendingReviews :many
-- Item dari kiriman yang sudah diterima/selesai dan belum diulas.
SELECT oi.id AS order_item_id, oi.product_name, o.order_no, s.delivered_at, k.name AS kitchen_name, p.slug AS product_slug,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM order_items oi
JOIN orders o ON o.id = oi.order_id
JOIN shipments s ON s.id = oi.shipment_id
JOIN kitchens k ON k.id = s.kitchen_id
JOIN products p ON p.id = oi.product_id
WHERE o.user_id = $1 AND s.status IN ('diterima','selesai')
  AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.order_item_id = oi.id)
ORDER BY s.delivered_at DESC;

-- name: ListMyReviews :many
SELECT r.id, r.rating, r.tags, r.body, r.status, r.created_at, p.name AS product_name, p.slug AS product_slug,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM reviews r JOIN products p ON p.id = r.product_id
WHERE r.user_id = $1 ORDER BY r.created_at DESC;

-- name: GetReviewableItem :one
SELECT oi.id, oi.product_id
FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN shipments s ON s.id = oi.shipment_id
WHERE oi.id = $1 AND o.user_id = $2 AND s.status IN ('diterima','selesai')
  AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.order_item_id = oi.id);

-- name: CreateReview :one
-- Ulasan masuk antrean moderasi ("tinjau") lalu ditayangkan admin.
INSERT INTO reviews (order_item_id, product_id, user_id, rating, tags, body, photo_upload_ids, flag_reason)
VALUES ($1, $2, $3, $4, $5, $6, $7, sqlc.narg(flag_reason)) RETURNING id, status;

-- name: CountConfirmedUploadsOwned :one
SELECT count(*)::int FROM uploads
WHERE id = ANY(@ids::uuid[]) AND owner_type = 'user' AND owner_id = @owner::uuid AND status = 'confirmed' AND purpose = @purpose::text;

-- name: CountActiveOrders :one
-- Pesanan yang masih berjalan (belum selesai/batal): akun tidak boleh dihapus.
SELECT count(*)::int FROM orders
WHERE user_id = $1 AND completed_at IS NULL AND payment_status IN ('menunggu_pembayaran','menunggu_verifikasi','bukti_ditolak','dibayar');

-- name: UpdateUserPhone :exec
UPDATE users SET phone = $2, updated_at = now() WHERE id = $1;

-- name: CountPendingReviews :one
SELECT count(*)::int
FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN shipments s ON s.id = oi.shipment_id
WHERE o.user_id = $1 AND s.status IN ('diterima','selesai')
  AND NOT EXISTS (SELECT 1 FROM reviews r WHERE r.order_item_id = oi.id);
