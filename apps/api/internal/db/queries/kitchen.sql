/* ---------- Portal penjual: akun ---------- */

-- name: GetKitchenMemberByAuthID :one
SELECT * FROM kitchen_members WHERE auth_user_id = $1;

-- name: GetKitchenMember :one
SELECT * FROM kitchen_members WHERE id = $1;

-- name: CreateKitchenMember :one
INSERT INTO kitchen_members (kitchen_id, auth_user_id, name, phone, email, must_change_password, created_by, status, linked_account)
VALUES (@kitchen_id, @auth_user_id, @name, @phone, @email, @must_change_password, @created_by, @status, @linked_account)
RETURNING *;

-- name: ListKitchenMembers :many
SELECT * FROM kitchen_members WHERE kitchen_id = $1 ORDER BY created_at;

-- name: SetKitchenMemberLogin :exec
-- Hasil percobaan login: gagal (attempts/locked_until) atau berhasil (reset + last_login_at).
UPDATE kitchen_members SET failed_attempts = @failed_attempts, locked_until = sqlc.narg(locked_until),
  last_login_at = CASE WHEN @success::bool THEN now() ELSE last_login_at END, updated_at = now()
WHERE id = @id;

-- name: SetKitchenMemberMustChange :exec
UPDATE kitchen_members SET must_change_password = $2, failed_attempts = 0, locked_until = NULL, updated_at = now() WHERE id = $1;

-- name: SetKitchenMemberStatus :execrows
UPDATE kitchen_members SET status = $3, updated_at = now() WHERE id = $1 AND kitchen_id = $2;

-- name: KitchenPortalInfo :one
SELECT k.id, k.name, k.slug, k.status, k.pic_name, k.pic_phone, k.pickup_address, ci.name AS city,
       k.payout_bank, k.payout_account_no, k.payout_account_name, k.story, k.since, k.certificates,
       k.accepting_orders, k.closed_from, k.closed_until, k.closed_reason, k.low_stock_threshold, k.notify_prefs,
       k.pending_story, k.profile_submitted_at, k.profile_reject_reason, k.pirt_no, k.halal_no,
       coalesce((SELECT pu.bucket || '|' || pu.object_key FROM uploads pu WHERE pu.id = k.pending_cover_upload_id), '')::text AS pending_image,
       coalesce(u.bucket || '|' || u.object_key, '')::text AS image
FROM kitchens k JOIN cities ci ON ci.id = k.city_id LEFT JOIN uploads u ON u.id = k.cover_upload_id
WHERE k.id = $1;

-- name: KitchenPickupSchedule :many
SELECT weekday, pickup_at::text AS pickup_at FROM pickup_schedules WHERE kitchen_id = $1 ORDER BY weekday;

-- name: KitchenSummary :one
SELECT
  (SELECT count(*) FROM shipments s JOIN orders o ON o.id = s.order_id
     WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status IN ('menunggu_jadwal','dikemas') AND s.kitchen_ready_at IS NULL)::int AS to_prepare,
  (SELECT count(*) FROM shipments s JOIN orders o ON o.id = s.order_id
     WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status IN ('menunggu_jadwal','dikemas') AND s.kitchen_ready_at IS NOT NULL)::int AS ready,
  (SELECT count(*) FROM shipments s WHERE s.kitchen_id = @kitchen_id AND s.status IN ('dikirim','diterima'))::int AS on_the_way,
  (SELECT count(*) FROM products p WHERE p.kitchen_id = @kitchen_id AND p.status = 'tayang')::int AS live_products,
  (SELECT count(*) FROM products p WHERE p.kitchen_id = @kitchen_id AND p.status = 'tayang' AND p.stock <= 5)::int AS low_stock,
  (SELECT count(*) FROM product_submissions ps WHERE ps.kitchen_id = @kitchen_id AND ps.status = 'menunggu')::int AS pending_submissions,
  (SELECT count(*) FROM product_submissions ps WHERE ps.kitchen_id = @kitchen_id AND ps.status = 'ditolak'
     AND ps.reviewed_at > now() - interval '14 days')::int AS rejected_recent,
  (SELECT count(*) FROM complaints c JOIN shipments s ON s.id = c.shipment_id WHERE s.kitchen_id = @kitchen_id AND c.status IN ('baru','diproses'))::int AS open_complaints;

/* ---------- Portal penjual: pesanan ---------- */

-- name: KitchenShipments :many
-- tab (docs/flow.md §8a): kemas | preorder | siap | dikirim | selesai | kendala. Hanya pesanan yang sudah dibayar.
SELECT s.id, s.seq, s.status, s.pickup_at, s.kitchen_ready_at, s.shipped_at, s.delivered_at, s.completed_at, s.ice_gel_packs,
       s.production_status, s.produce_by, s.pack_checklist, s.pack_temp_c, s.kitchen_issue, s.kitchen_issue_at,
       s.kitchen_note, s.packed_at,
       coalesce((SELECT su.bucket || '|' || su.object_key FROM uploads su WHERE su.id = s.sealed_photo_upload_id), '')::text AS sealed_photo,
       s.sealed_photo_upload_id,
       (SELECT count(*) FROM shipments x WHERE x.order_id = s.order_id)::int AS shipment_count,
       o.order_no, o.created_at AS ordered_at, o.paid_at,
       split_part(u.name, ' ', 1)::text AS buyer_first_name,
       coalesce(o.address_snapshot->>'city', '')::text AS buyer_city,
       (SELECT coalesce(sum(oi.qty * oi.unit_cost), 0) FROM order_items oi WHERE oi.shipment_id = s.id)::bigint AS cost_value,
       NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.shipment_id = s.id AND oi.unit_cost IS NULL)::bool AS cost_complete
FROM shipments s JOIN orders o ON o.id = s.order_id JOIN users u ON u.id = o.user_id
WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar'
  AND CASE @tab::text
        WHEN 'kemas' THEN s.status IN ('menunggu_jadwal','dikemas') AND s.kitchen_ready_at IS NULL
                          AND coalesce(s.production_status, 'selesai') = 'selesai'
                          AND (s.kitchen_issue IS NULL OR s.kitchen_issue_resolved_at IS NOT NULL)
        WHEN 'preorder' THEN s.status IN ('menunggu_jadwal','dikemas') AND s.production_status IN ('menunggu','diproduksi')
        WHEN 'siap' THEN s.status IN ('menunggu_jadwal','dikemas') AND s.kitchen_ready_at IS NOT NULL
        WHEN 'dikirim' THEN s.status IN ('dikirim','diterima')
        WHEN 'kendala' THEN s.kitchen_issue IS NOT NULL AND s.kitchen_issue_resolved_at IS NULL AND s.status NOT IN ('selesai','dibatalkan')
        ELSE s.status IN ('selesai','bermasalah','dibatalkan') AND coalesce(s.completed_at, s.updated_at) > now() - interval '60 days'
      END
ORDER BY CASE WHEN @tab::text IN ('kemas','siap') THEN coalesce(s.pickup_at, o.paid_at) END ASC NULLS LAST,
         CASE WHEN @tab::text = 'preorder' THEN s.produce_by END ASC NULLS LAST,
         coalesce(s.completed_at, s.shipped_at, o.paid_at) DESC
LIMIT 200;

-- name: KitchenTabCounts :one
SELECT
  count(*) FILTER (WHERE s.status IN ('menunggu_jadwal','dikemas') AND s.kitchen_ready_at IS NULL AND coalesce(s.production_status, 'selesai') = 'selesai'
                     AND (s.kitchen_issue IS NULL OR s.kitchen_issue_resolved_at IS NOT NULL))::int AS kemas,
  count(*) FILTER (WHERE s.status IN ('menunggu_jadwal','dikemas') AND s.production_status IN ('menunggu','diproduksi'))::int AS preorder,
  count(*) FILTER (WHERE s.status IN ('menunggu_jadwal','dikemas') AND s.kitchen_ready_at IS NOT NULL)::int AS siap,
  count(*) FILTER (WHERE s.status IN ('dikirim','diterima'))::int AS dikirim,
  count(*) FILTER (WHERE s.kitchen_issue IS NOT NULL AND s.kitchen_issue_resolved_at IS NULL AND s.status NOT IN ('selesai','dibatalkan'))::int AS kendala
FROM shipments s JOIN orders o ON o.id = s.order_id
WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar';

-- name: KitchenShipmentItems :many
SELECT oi.shipment_id, oi.product_id, oi.product_name, oi.variant_label, oi.qty, oi.unit_cost, oi.preorder_days,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM order_items oi WHERE oi.shipment_id = ANY(@ids::uuid[]) ORDER BY oi.shipment_id, oi.position;

-- name: KitchenGetShipment :one
SELECT s.*, o.order_no, o.id AS order_id_ref, o.payment_status
FROM shipments s JOIN orders o ON o.id = s.order_id
WHERE s.id = @id AND s.kitchen_id = @kitchen_id;

-- name: SetShipmentKitchenReady :one
-- Hanya kiriman milik dapur ini yang sudah dibayar, sudah selesai produksi, dan belum dijemput.
UPDATE shipments s SET kitchen_ready_at = CASE WHEN @ready::bool THEN now() END,
       packed_at = CASE WHEN @ready::bool THEN coalesce(s.packed_at, now()) ELSE s.packed_at END, updated_at = now()
FROM orders o
WHERE s.id = @id AND s.kitchen_id = @kitchen_id AND o.id = s.order_id AND o.payment_status = 'dibayar'
  AND s.status IN ('menunggu_jadwal','dikemas') AND coalesce(s.production_status, 'selesai') = 'selesai'
RETURNING s.kitchen_ready_at, o.id AS order_id, o.order_no, s.seq;

-- name: SetShipmentPack :one
-- Checklist kemas, foto paket tersegel, suhu freezer. Tidak bisa diubah setelah dijemput.
UPDATE shipments s SET pack_checklist = @pack_checklist, sealed_photo_upload_id = sqlc.narg(sealed_photo_upload_id),
       pack_temp_c = sqlc.narg(pack_temp_c), updated_at = now()
FROM orders o
WHERE s.id = @id AND s.kitchen_id = @kitchen_id AND o.id = s.order_id AND o.payment_status = 'dibayar'
  AND s.status IN ('menunggu_jadwal','dikemas')
RETURNING s.id;

-- name: SetShipmentProduction :one
UPDATE shipments s SET production_status = @production_status, updated_at = now()
FROM orders o
WHERE s.id = @id AND s.kitchen_id = @kitchen_id AND o.id = s.order_id AND o.payment_status = 'dibayar'
  AND s.status IN ('menunggu_jadwal','dikemas') AND s.production_status IS NOT NULL
RETURNING o.id AS order_id, o.order_no, s.seq;

-- name: ReportShipmentIssue :one
UPDATE shipments s SET kitchen_issue = @issue, kitchen_issue_at = now(), kitchen_issue_resolved_at = NULL, kitchen_ready_at = NULL, updated_at = now()
FROM orders o
WHERE s.id = @id AND s.kitchen_id = @kitchen_id AND o.id = s.order_id AND o.payment_status = 'dibayar'
  AND s.status IN ('menunggu_jadwal','dikemas')
RETURNING o.id AS order_id, o.order_no, s.seq;

-- name: AddOrderEventKitchen :exec
INSERT INTO order_events (order_id, shipment_id, actor_type, actor_id, type, message) VALUES ($1, $2, 'sistem', NULL, $3, $4);

/* ---------- Portal penjual: produk ---------- */

-- name: KitchenProducts :many
SELECT p.id, p.name, p.slug, p.status, p.price, p.distributor_price, p.stock, p.net_weight, p.contents, p.version, p.sold_count, p.updated_at,
       p.storage_temp, p.min_order, p.preorder_enabled, p.preorder_days, p.preorder_weekly_quota, p.preorder_max_per_order,
       c.name AS category_name,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1), '')::text AS image,
       coalesce((SELECT ps.id::text FROM product_submissions ps WHERE ps.product_id = p.id AND ps.status = 'menunggu' LIMIT 1), '')::text AS pending_id,
       coalesce((SELECT ps.reject_reason FROM product_submissions ps WHERE ps.product_id = p.id AND ps.status <> 'menunggu'
                 ORDER BY ps.created_at DESC LIMIT 1), '')::text AS last_reject_reason,
       coalesce((SELECT ps.status FROM product_submissions ps WHERE ps.product_id = p.id
                 ORDER BY ps.created_at DESC LIMIT 1), '')::text AS last_submission_status
FROM products p JOIN categories c ON c.id = p.category_id
WHERE p.kitchen_id = $1 AND p.status <> 'arsip'
ORDER BY p.name;

-- name: KitchenNewSubmissions :many
-- Pengajuan produk baru (belum punya product_id) yang menunggu / ditolak 30 hari terakhir.
SELECT id, payload, status, reject_reason, created_at, reviewed_at FROM product_submissions
WHERE kitchen_id = $1 AND product_id IS NULL
  AND (status = 'menunggu' OR (status = 'ditolak' AND coalesce(reviewed_at, created_at) > now() - interval '30 days'))
ORDER BY created_at DESC;

-- name: KitchenGetProduct :one
SELECT * FROM products WHERE id = $1 AND kitchen_id = $2;

-- name: SetKitchenProductStock :one
UPDATE products SET stock = @stock, updated_at = now(), version = version + 1
WHERE id = @id AND kitchen_id = @kitchen_id AND status <> 'arsip' RETURNING version, stock;

-- name: SetKitchenProductStatus :one
UPDATE products SET status = @status, updated_at = now(), version = version + 1
WHERE id = @id AND kitchen_id = @kitchen_id AND status <> 'arsip' RETURNING version;

-- name: CreateProductSubmission :one
INSERT INTO product_submissions (kitchen_id, product_id, base_version, payload, submitted_by)
VALUES (@kitchen_id, sqlc.narg(product_id), sqlc.narg(base_version), @payload, @submitted_by) RETURNING id;

-- name: UpdatePendingSubmission :execrows
UPDATE product_submissions SET payload = @payload, base_version = sqlc.narg(base_version), submitted_by = @submitted_by, created_at = now(), updated_at = now()
WHERE id = @id AND kitchen_id = @kitchen_id AND status = 'menunggu';

-- name: GetKitchenSubmission :one
SELECT * FROM product_submissions WHERE id = $1 AND kitchen_id = $2;

-- name: PendingSubmissionFor :one
SELECT * FROM product_submissions WHERE product_id = $1 AND status = 'menunggu';

-- name: CancelKitchenSubmission :execrows
UPDATE product_submissions SET status = 'dibatalkan', updated_at = now() WHERE id = $1 AND kitchen_id = $2 AND status = 'menunggu';

-- name: UploadOwnedByKitchen :one
-- Foto boleh dipakai pengajuan kalau diunggah akun penjual dapur ini, atau sudah menjadi foto produk dapur ini.
SELECT EXISTS (
  SELECT 1 FROM uploads u WHERE u.id = @upload_id AND u.purpose = 'product_image' AND u.status = 'confirmed' AND (
    (u.owner_type = 'kitchen' AND u.owner_id IN (SELECT m.id FROM kitchen_members m WHERE m.kitchen_id = @kitchen_id))
    OR EXISTS (SELECT 1 FROM product_images pi JOIN products p ON p.id = pi.product_id WHERE pi.upload_id = u.id AND p.kitchen_id = @kitchen_id)
  )
)::bool;

-- name: UploadImageKeys :many
SELECT id, (bucket || '|' || object_key)::text AS image FROM uploads WHERE id = ANY(@ids::uuid[]);

/* ---------- Admin: pengajuan produk dari dapur ---------- */

-- name: AdminListSubmissions :many
SELECT ps.id, ps.kitchen_id, ps.product_id, ps.status, ps.reject_reason, ps.created_at, ps.reviewed_at, ps.payload,
       k.name AS kitchen_name, m.name AS submitted_by_name, coalesce(p.name, '')::text AS current_name
FROM product_submissions ps JOIN kitchens k ON k.id = ps.kitchen_id JOIN kitchen_members m ON m.id = ps.submitted_by
LEFT JOIN products p ON p.id = ps.product_id
WHERE (sqlc.arg(status)::text = '' AND ps.status = 'menunggu')
   OR (sqlc.arg(status)::text = 'riwayat' AND ps.status IN ('disetujui','ditolak') AND ps.reviewed_at > now() - interval '60 days')
ORDER BY CASE WHEN ps.status = 'menunggu' THEN ps.created_at END ASC, ps.reviewed_at DESC
LIMIT 200;

-- name: AdminGetSubmission :one
SELECT ps.*, k.name AS kitchen_name, k.pic_phone, m.name AS submitted_by_name, m.phone AS submitted_by_phone
FROM product_submissions ps JOIN kitchens k ON k.id = ps.kitchen_id JOIN kitchen_members m ON m.id = ps.submitted_by
WHERE ps.id = $1;

-- name: ReviewSubmission :execrows
UPDATE product_submissions SET status = @status, reject_reason = sqlc.narg(reject_reason), reviewed_by = @reviewed_by, reviewed_at = now(),
  product_id = coalesce(product_id, sqlc.narg(product_id)), updated_at = now()
WHERE id = @id AND status = 'menunggu';

-- name: CountPendingSubmissions :one
SELECT count(*)::int FROM product_submissions WHERE status = 'menunggu';

-- name: KitchenMemberPhones :many
SELECT name, phone FROM kitchen_members WHERE kitchen_id = $1 AND status = 'aktif';

-- name: SupersedeRejectedSubmission :exec
-- Pengajuan produk baru yang ditolak lalu diajukan ulang: yang lama tidak ditampilkan lagi.
UPDATE product_submissions SET status = 'dibatalkan', updated_at = now() WHERE id = $1 AND kitchen_id = $2 AND status = 'ditolak' AND product_id IS NULL;
