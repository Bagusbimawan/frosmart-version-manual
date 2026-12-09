/* Portal penjual v2 (docs/flow.md §7, §8a). Semua query portal dibatasi kitchen_id milik akun (cegah IDOR). */

/* ---------- Dapur: pengaturan ---------- */

-- name: SetKitchenAccepting :exec
UPDATE kitchens SET accepting_orders = @accepting, updated_at = now() WHERE id = @id;

-- name: SetKitchenClosure :exec
UPDATE kitchens SET closed_from = sqlc.narg(closed_from), closed_until = sqlc.narg(closed_until), closed_reason = @closed_reason, updated_at = now()
WHERE id = @id;

-- name: SetKitchenLowStockThreshold :exec
UPDATE kitchens SET low_stock_threshold = @low_stock_threshold, updated_at = now() WHERE id = @id;

-- name: SetKitchenNotifyPrefs :exec
UPDATE kitchens SET notify_prefs = @notify_prefs, updated_at = now() WHERE id = @id;

-- name: SubmitKitchenProfile :exec
-- Cerita & foto sampul baru menunggu dicek admin (yang tayang tidak berubah).
UPDATE kitchens SET pending_story = sqlc.narg(pending_story), pending_cover_upload_id = coalesce(sqlc.narg(pending_cover_upload_id), pending_cover_upload_id),
       profile_submitted_at = now(), profile_reject_reason = NULL, updated_at = now()
WHERE id = @id;

-- name: ApplyKitchenProfile :one
UPDATE kitchens SET story = coalesce(pending_story, story), cover_upload_id = coalesce(pending_cover_upload_id, cover_upload_id),
       pending_story = NULL, pending_cover_upload_id = NULL, profile_submitted_at = NULL, profile_reject_reason = NULL, updated_at = now()
WHERE id = @id AND profile_submitted_at IS NOT NULL
RETURNING id;

-- name: RejectKitchenProfile :one
UPDATE kitchens SET pending_story = NULL, pending_cover_upload_id = NULL, profile_submitted_at = NULL, profile_reject_reason = @reason, updated_at = now()
WHERE id = @id AND profile_submitted_at IS NOT NULL
RETURNING id;

-- name: LockKitchen :one
SELECT id, name, payout_bank, payout_account_no, payout_account_name FROM kitchens WHERE id = $1 FOR UPDATE;

-- name: KitchenNotifyTarget :one
SELECT id, name, pic_phone, notify_prefs, low_stock_threshold FROM kitchens WHERE id = $1;

/* ---------- Beranda ---------- */

-- name: KitchenDashboard :one
SELECT
  (SELECT count(*) FROM shipments s JOIN orders o ON o.id = s.order_id
    WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status IN ('menunggu_jadwal','dikemas')
      AND s.kitchen_ready_at IS NULL AND coalesce(s.production_status, 'selesai') = 'selesai'
      AND (s.kitchen_issue IS NULL OR s.kitchen_issue_resolved_at IS NOT NULL))::int AS to_pack,
  (SELECT count(*) FROM shipments s JOIN orders o ON o.id = s.order_id
    WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status IN ('menunggu_jadwal','dikemas') AND s.kitchen_ready_at IS NOT NULL)::int AS ready,
  (SELECT count(*) FROM shipments s JOIN orders o ON o.id = s.order_id
    WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status IN ('menunggu_jadwal','dikemas')
      AND s.production_status IN ('menunggu','diproduksi'))::int AS preorders,
  (SELECT coalesce(sum(oi.qty), 0) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id JOIN orders o ON o.id = s.order_id
    WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status IN ('menunggu_jadwal','dikemas')
      AND s.production_status IN ('menunggu','diproduksi') AND oi.preorder_days IS NOT NULL)::int AS preorder_qty,
  -- YYYY-MM-DD, '' = tidak ada pre-order berjalan.
  coalesce((SELECT min(s.produce_by)::text FROM shipments s JOIN orders o ON o.id = s.order_id
    WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.production_status IN ('menunggu','diproduksi')), '')::text AS preorder_first,
  coalesce((SELECT max(s.produce_by)::text FROM shipments s JOIN orders o ON o.id = s.order_id
    WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.production_status IN ('menunggu','diproduksi')), '')::text AS preorder_last,
  (SELECT count(*) FROM shipments s WHERE s.kitchen_id = @kitchen_id AND s.kitchen_issue IS NOT NULL AND s.kitchen_issue_resolved_at IS NULL
      AND s.status NOT IN ('selesai','dibatalkan'))::int AS issues,
  (SELECT coalesce(round(sum(p.rating_avg * p.rating_count) / nullif(sum(p.rating_count), 0), 1), 0)
     FROM products p WHERE p.kitchen_id = @kitchen_id AND p.status <> 'arsip')::float8 AS rating_avg,
  (SELECT coalesce(sum(p.rating_count), 0) FROM products p WHERE p.kitchen_id = @kitchen_id AND p.status <> 'arsip')::int AS rating_count,
  (SELECT count(*) FROM complaints c JOIN shipments s ON s.id = c.shipment_id
    WHERE s.kitchen_id = @kitchen_id AND c.status IN ('baru','diproses'))::int AS open_complaints,
  (SELECT count(*) FROM complaints c JOIN shipments s ON s.id = c.shipment_id
    WHERE s.kitchen_id = @kitchen_id AND c.kitchen_request IS NOT NULL AND c.kitchen_responded_at IS NULL AND c.status IN ('baru','diproses'))::int AS complaints_need_reply,
  coalesce((SELECT string_agg(p.name, ', ' ORDER BY p.stock) FROM products p JOIN kitchens k ON k.id = p.kitchen_id
     WHERE p.kitchen_id = @kitchen_id AND p.status = 'tayang' AND p.stock > 0 AND p.stock <= k.low_stock_threshold), '')::text AS low_stock_names,
  (SELECT count(*) FROM products p JOIN kitchens k ON k.id = p.kitchen_id
     WHERE p.kitchen_id = @kitchen_id AND p.status = 'tayang' AND p.stock > 0 AND p.stock <= k.low_stock_threshold)::int AS low_stock,
  (SELECT count(*) FROM product_submissions ps WHERE ps.kitchen_id = @kitchen_id AND ps.status = 'menunggu')::int AS pending_submissions,
  (SELECT count(*) FROM product_submissions ps WHERE ps.kitchen_id = @kitchen_id AND ps.status = 'ditolak'
     AND ps.reviewed_at > now() - interval '14 days')::int AS rejected_recent;

/* ---------- Saldo & pencairan ---------- */

-- name: KitchenBalance :one
-- Bisa dicairkan = hak dari kiriman Selesai (tanpa komplain terbuka) − refund dapur − pencairan mingguan lama yang dibayar − pengajuan aktif/dibayar.
SELECT
  (SELECT coalesce(sum(oi.qty * oi.unit_cost), 0) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id
    WHERE s.kitchen_id = @kitchen_id AND s.status = 'selesai' AND oi.unit_cost IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM complaints c WHERE c.shipment_id = s.id AND c.status IN ('baru','diproses')))::bigint AS earned,
  (SELECT coalesce(sum(r.amount), 0) FROM refunds r WHERE r.kitchen_id = @kitchen_id AND r.liable_party = 'dapur' AND r.status = 'ditransfer')::bigint AS refunds,
  (SELECT coalesce(sum(p.kitchen_due), 0) FROM payouts p WHERE p.kitchen_id = @kitchen_id AND p.status = 'dibayar')::bigint AS legacy_paid,
  (SELECT coalesce(sum(pr.amount), 0) FROM payout_requests pr WHERE pr.kitchen_id = @kitchen_id AND pr.status = 'dibayar')::bigint AS requested_paid,
  (SELECT coalesce(sum(pr.amount), 0) FROM payout_requests pr WHERE pr.kitchen_id = @kitchen_id AND pr.status = 'diajukan')::bigint AS processing,
  (SELECT coalesce(sum(oi.qty * oi.unit_cost), 0) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id JOIN orders o ON o.id = s.order_id
    WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND oi.unit_cost IS NOT NULL
      AND (s.status IN ('menunggu_jadwal','dikemas','dikirim','diterima','bermasalah')
           OR (s.status = 'selesai' AND EXISTS (SELECT 1 FROM complaints c WHERE c.shipment_id = s.id AND c.status IN ('baru','diproses')))))::bigint AS held,
  (SELECT count(DISTINCT s.order_id) FROM shipments s WHERE s.kitchen_id = @kitchen_id AND s.status = 'selesai')::int AS completed_orders,
  (SELECT count(*) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id
    WHERE s.kitchen_id = @kitchen_id AND s.status = 'selesai' AND oi.unit_cost IS NULL)::int AS items_without_cost;

-- name: KitchenLedger :many
-- Mutasi saldo: kiriman selesai (+ harga distributor) dan refund yang ditanggung dapur (−), terbaru dulu.
SELECT * FROM (
  SELECT 'pesanan'::text AS kind, o.order_no AS ref, s.completed_at AS at,
         coalesce(string_agg(oi.product_name || ' ×' || oi.qty, ' · ' ORDER BY oi.position), '')::text AS description,
         coalesce(sum(oi.qty * oi.unit_cost), 0)::bigint AS amount, bool_and(oi.unit_cost IS NOT NULL)::bool AS complete
  FROM shipments s JOIN orders o ON o.id = s.order_id JOIN order_items oi ON oi.shipment_id = s.id
  WHERE s.kitchen_id = @kitchen_id AND s.status = 'selesai' AND s.completed_at IS NOT NULL
  GROUP BY o.order_no, s.id, s.completed_at
  UNION ALL
  SELECT 'refund'::text, coalesce(c.complaint_no, o.order_no), r.transferred_at,
         ('Refund ditanggung dapur' || coalesce(' · ' || c.category, ''))::text, -r.amount, true
  FROM refunds r JOIN orders o ON o.id = r.order_id LEFT JOIN complaints c ON c.id = r.complaint_id
  WHERE r.kitchen_id = @kitchen_id AND r.liable_party = 'dapur' AND r.status = 'ditransfer' AND r.transferred_at IS NOT NULL
) m
ORDER BY at DESC
LIMIT sqlc.arg(lim)::int;

-- name: KitchenPayoutRequests :many
SELECT pr.id, pr.request_no, pr.amount, pr.status, pr.requested_at, pr.paid_at, pr.reject_reason, pr.rejected_at,
       (pr.proof_upload_id IS NOT NULL)::bool AS has_proof
FROM payout_requests pr WHERE pr.kitchen_id = $1 ORDER BY pr.requested_at DESC LIMIT 50;

-- name: CreatePayoutRequest :one
INSERT INTO payout_requests (request_no, kitchen_id, amount, bank_snapshot, requested_by)
VALUES ('PNC-' || lpad(nextval('payout_request_seq')::text, 4, '0'), @kitchen_id, @amount, @bank_snapshot, @requested_by)
RETURNING id, request_no, amount, status, requested_at;

-- name: KitchenPayoutProof :one
SELECT u.bucket, u.object_key FROM payout_requests pr JOIN uploads u ON u.id = pr.proof_upload_id
WHERE pr.id = @id AND pr.kitchen_id = @kitchen_id;

-- name: KitchenDailySold :many
-- Pak terjual per hari (tanggal bayar WIB) sejak @from_day.
SELECT (o.paid_at AT TIME ZONE 'Asia/Jakarta')::date AS day, coalesce(sum(oi.qty), 0)::int AS qty
FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id JOIN orders o ON o.id = s.order_id
WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status <> 'dibatalkan'
  AND o.paid_at >= (sqlc.arg(from_day)::date::timestamp AT TIME ZONE 'Asia/Jakarta')
GROUP BY 1 ORDER BY 1;

-- name: KitchenTopProducts :many
SELECT oi.product_id, max(oi.product_name)::text AS name, coalesce(sum(oi.qty), 0)::int AS qty,
       coalesce(sum(oi.qty * oi.unit_cost), 0)::bigint AS value,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = oi.product_id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id JOIN orders o ON o.id = s.order_id
WHERE s.kitchen_id = @kitchen_id AND o.payment_status = 'dibayar' AND s.status <> 'dibatalkan'
  AND o.paid_at >= (sqlc.arg(from_day)::date::timestamp AT TIME ZONE 'Asia/Jakarta')
GROUP BY oi.product_id ORDER BY qty DESC LIMIT 5;

/* ---------- Admin: pengajuan pencairan ---------- */

-- name: AdminPayoutRequests :many
SELECT pr.id, pr.request_no, pr.amount, pr.status, pr.requested_at, pr.paid_at, pr.reject_reason, pr.bank_snapshot,
       k.id AS kitchen_id, k.name AS kitchen_name, k.pic_name, k.pic_phone, coalesce(m.name, '')::text AS requested_by_name,
       coalesce(a.name, '')::text AS paid_by_name
FROM payout_requests pr JOIN kitchens k ON k.id = pr.kitchen_id
LEFT JOIN kitchen_members m ON m.id = pr.requested_by LEFT JOIN admins a ON a.id = pr.paid_by
WHERE (sqlc.arg(status)::text = '' AND pr.status = 'diajukan')
   OR (sqlc.arg(status)::text = 'riwayat' AND pr.status <> 'diajukan')
ORDER BY CASE WHEN pr.status = 'diajukan' THEN pr.requested_at END ASC, pr.requested_at DESC
LIMIT 200;

-- name: LockPayoutRequest :one
SELECT pr.*, k.name AS kitchen_name, k.pic_name, k.pic_phone, k.payout_bank, k.payout_account_no, k.payout_account_name
FROM payout_requests pr JOIN kitchens k ON k.id = pr.kitchen_id WHERE pr.id = $1 FOR UPDATE OF pr;

-- name: MarkPayoutRequestPaid :exec
UPDATE payout_requests SET status = 'dibayar', proof_upload_id = @proof_upload_id, paid_by = @paid_by, paid_at = now()
WHERE id = @id AND status = 'diajukan';

-- name: RejectPayoutRequest :exec
UPDATE payout_requests SET status = 'ditolak', reject_reason = @reject_reason, rejected_by = @rejected_by, rejected_at = now()
WHERE id = @id AND status = 'diajukan';

-- name: CountActivePayoutRequests :one
SELECT count(*)::int FROM payout_requests WHERE status = 'diajukan';

-- name: AdminPayoutRequestProof :one
SELECT u.bucket, u.object_key FROM payout_requests pr JOIN uploads u ON u.id = pr.proof_upload_id WHERE pr.id = $1;

/* ---------- Riwayat aktivitas ---------- */

-- name: AddKitchenActivity :exec
INSERT INTO kitchen_activity (kitchen_id, product_id, actor_type, actor_name, message)
VALUES (@kitchen_id, sqlc.narg(product_id), @actor_type, @actor_name, @message);

-- name: ListKitchenActivity :many
SELECT id, product_id, actor_type, actor_name, message, created_at FROM kitchen_activity
WHERE kitchen_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20;

/* ---------- Kabar untuk dapur + antrean WA ---------- */

-- name: AddKitchenNotification :one
INSERT INTO kitchen_notifications (kitchen_id, kind, title, body, link, wa_status, wa_recipient, wa_next_at)
VALUES (@kitchen_id, @kind, @title, @body, sqlc.narg(link), @wa_status, sqlc.narg(wa_recipient), coalesce(sqlc.narg(wa_next_at), now()))
RETURNING id;

-- name: SkipKitchenWAByLink :exec
-- Pembayaran dibatalkan dalam jendela undo: kabar "pesanan baru" yang belum terkirim tidak jadi dikirim.
UPDATE kitchen_notifications SET wa_status = 'dilewati', wa_error = @reason WHERE link = @link AND wa_status = 'antre';

-- name: ListKitchenNotifications :many
SELECT id, kind, title, body, link, created_at FROM kitchen_notifications
WHERE kitchen_id = $1 AND kind IN ('pencairan','produk','komplain','info') ORDER BY created_at DESC LIMIT 5;

-- name: ClaimKitchenWA :many
UPDATE kitchen_notifications n SET wa_attempts = n.wa_attempts + 1, wa_next_at = now() + interval '5 minutes'
WHERE n.id IN (SELECT x.id FROM kitchen_notifications x WHERE x.wa_status = 'antre' AND x.wa_next_at <= now()
               ORDER BY x.id LIMIT $1 FOR UPDATE SKIP LOCKED)
RETURNING n.id, n.kitchen_id, n.kind, n.title, n.body, n.link, n.wa_recipient, n.wa_attempts, n.created_at;

-- name: FinishKitchenWA :exec
UPDATE kitchen_notifications SET wa_status = @wa_status, wa_error = sqlc.narg(wa_error),
       wa_sent_at = CASE WHEN @wa_status::text = 'terkirim' THEN now() END
WHERE id = @id;

-- name: RetryKitchenWA :exec
UPDATE kitchen_notifications SET wa_error = sqlc.narg(wa_error), wa_next_at = @wa_next_at WHERE id = @id;

-- name: KitchensWithNewReviews :many
-- Ringkasan ulasan harian: dapur yang punya ulasan tayang baru sejak @since.
SELECT p.kitchen_id, count(*)::int AS reviews, round(avg(r.rating), 1)::float8 AS avg_rating
FROM reviews r JOIN products p ON p.id = r.product_id
WHERE r.status = 'tayang' AND r.created_at >= @since
GROUP BY p.kitchen_id;

/* ---------- Produk: pre-order langsung ---------- */

-- name: SetKitchenProductPreorder :one
UPDATE products SET preorder_enabled = @preorder_enabled, preorder_days = @preorder_days,
       preorder_weekly_quota = sqlc.narg(preorder_weekly_quota), preorder_max_per_order = @preorder_max_per_order,
       updated_at = now(), version = version + 1
WHERE id = @id AND kitchen_id = @kitchen_id AND status <> 'arsip'
RETURNING version, preorder_enabled, preorder_days, preorder_weekly_quota, preorder_max_per_order;

/* ---------- Komplain & ulasan ---------- */

-- name: KitchenComplaints :many
SELECT c.id, c.complaint_no, c.category, c.status, c.message, c.created_at, c.kitchen_request, c.kitchen_due_at, c.kitchen_responded_at,
       c.decision, c.liable_party, o.order_no, s.seq,
       coalesce((SELECT string_agg(oi.product_name, ', ' ORDER BY oi.position) FROM order_items oi WHERE oi.shipment_id = s.id), '')::text AS products
FROM complaints c JOIN shipments s ON s.id = c.shipment_id JOIN orders o ON o.id = c.order_id
WHERE s.kitchen_id = $1
ORDER BY (c.kitchen_request IS NOT NULL AND c.kitchen_responded_at IS NULL AND c.status IN ('baru','diproses')) DESC, c.created_at DESC
LIMIT 100;

-- name: KitchenComplaint :one
SELECT c.*, o.order_no, s.seq, s.packed_at, s.kitchen_ready_at,
       coalesce((SELECT su.bucket || '|' || su.object_key FROM uploads su WHERE su.id = s.sealed_photo_upload_id), '')::text AS sealed_photo,
       coalesce((SELECT string_agg(oi.product_name || ' × ' || oi.qty, ', ' ORDER BY oi.position) FROM order_items oi WHERE oi.shipment_id = s.id), '')::text AS products
FROM complaints c JOIN shipments s ON s.id = c.shipment_id JOIN orders o ON o.id = c.order_id
WHERE c.id = @id AND s.kitchen_id = @kitchen_id;

-- name: KitchenRespondComplaint :one
UPDATE complaints c SET kitchen_response = @kitchen_response, kitchen_response_photo_ids = @photo_ids, kitchen_responded_at = now(),
       kitchen_responded_by = @member_id
FROM shipments s
WHERE c.id = @id AND s.id = c.shipment_id AND s.kitchen_id = @kitchen_id AND c.status IN ('baru','diproses')
RETURNING c.id, c.complaint_no, c.order_id;

-- name: RequestKitchenChronology :one
UPDATE complaints c SET kitchen_request = @kitchen_request, kitchen_requested_at = now(), kitchen_requested_by = @admin_id,
       kitchen_due_at = @kitchen_due_at, kitchen_response = NULL, kitchen_response_photo_ids = '{}', kitchen_responded_at = NULL,
       kitchen_responded_by = NULL
FROM shipments s
WHERE c.id = @id AND s.id = c.shipment_id AND c.status IN ('baru','diproses')
RETURNING c.id, c.complaint_no, c.order_id, s.kitchen_id;

-- name: KitchenReviews :many
SELECT r.id, r.rating, r.tags, r.body, r.admin_reply, r.created_at, p.name AS product_name,
       split_part(u.name, ' ', 1)::text AS buyer_first_name
FROM reviews r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.user_id
WHERE p.kitchen_id = $1 AND r.status = 'tayang'
ORDER BY r.created_at DESC LIMIT 50;

/* ---------- Akun penjual: undangan ---------- */

-- name: CreateKitchenInvite :one
INSERT INTO kitchen_invites (member_id, token_hash, purpose, expires_at, created_by)
VALUES (@member_id, @token_hash, @purpose, @expires_at, sqlc.narg(created_by))
RETURNING id, expires_at;

-- name: RevokeMemberInvites :exec
UPDATE kitchen_invites SET used_at = now() WHERE member_id = $1 AND used_at IS NULL;

-- name: GetKitchenInvite :one
SELECT i.id, i.member_id, i.purpose, i.expires_at, i.used_at, m.name, m.phone, m.email, m.status AS member_status, m.auth_user_id,
       m.kitchen_id, m.must_change_password, m.linked_account, k.name AS kitchen_name
FROM kitchen_invites i JOIN kitchen_members m ON m.id = i.member_id JOIN kitchens k ON k.id = m.kitchen_id
WHERE i.token_hash = $1;

-- name: UseKitchenInvite :execrows
UPDATE kitchen_invites SET used_at = now() WHERE id = $1 AND used_at IS NULL AND expires_at > now();

-- name: ActivateKitchenMember :exec
UPDATE kitchen_members SET status = CASE WHEN status = 'diundang' THEN 'aktif' ELSE status END, must_change_password = false,
       agreed_at = coalesce(agreed_at, CASE WHEN @agreed::bool THEN now() END), failed_attempts = 0, locked_until = NULL, updated_at = now()
WHERE id = @id;

-- name: LatestMemberInvite :one
SELECT purpose, expires_at, used_at, created_at FROM kitchen_invites WHERE member_id = $1 ORDER BY created_at DESC LIMIT 1;

-- name: SetKitchenMemberUA :exec
UPDATE kitchen_members SET last_login_ua = $2 WHERE id = $1;

/* ---------- Kiriman: admin ---------- */

-- name: ResolveShipmentIssue :one
UPDATE shipments SET kitchen_issue_resolved_at = now(), updated_at = now()
WHERE id = $1 AND kitchen_issue IS NOT NULL AND kitchen_issue_resolved_at IS NULL
RETURNING order_id, seq, kitchen_id;

-- name: SetShipmentKitchenNote :exec
UPDATE shipments SET kitchen_note = $2, updated_at = now() WHERE id = $1;

-- name: SetOrderProduceBy :exec
-- Saat pembayaran diterima: target produksi = tanggal bayar (WIB) + lama produksi terlama di kiriman itu.
UPDATE shipments s SET produce_by = (now() AT TIME ZONE 'Asia/Jakarta')::date
       + (SELECT coalesce(max(oi.preorder_days), 0) FROM order_items oi WHERE oi.shipment_id = s.id)::int
WHERE s.order_id = $1 AND s.production_status IS NOT NULL;

-- name: OrderKitchenSummaries :many
-- Untuk kabar "pesanan baru dibayar" ke tiap dapur di satu pesanan.
SELECT s.kitchen_id, s.seq, o.order_no,
       coalesce((SELECT string_agg(oi.product_name || ' ×' || oi.qty, ', ' ORDER BY oi.position) FROM order_items oi WHERE oi.shipment_id = s.id), '')::text AS items,
       (s.production_status IS NOT NULL)::bool AS has_preorder, s.pickup_at
FROM shipments s JOIN orders o ON o.id = s.order_id WHERE s.order_id = $1 ORDER BY s.seq;
