/* ---------- Pencairan dapur ---------- */

-- name: PayoutBase :many
-- Per dapur: kiriman yang selesai dalam periode (nilai produk) + refund yang ditanggung dapur.
SELECT k.id AS kitchen_id, k.name, k.pic_name, k.pic_phone, k.payout_bank, k.payout_account_no, k.payout_account_name,
       k.revenue_share_note,
       (SELECT count(DISTINCT s.order_id) FROM shipments s WHERE s.kitchen_id = k.id AND s.status = 'selesai'
          AND s.completed_at >= sqlc.arg(from_ts) AND s.completed_at < sqlc.arg(to_ts))::int AS orders,
       (SELECT coalesce(sum(oi.qty), 0) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id WHERE s.kitchen_id = k.id AND s.status = 'selesai'
          AND s.completed_at >= sqlc.arg(from_ts) AND s.completed_at < sqlc.arg(to_ts))::int AS items,
       (SELECT coalesce(sum(oi.qty * oi.unit_price), 0) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id WHERE s.kitchen_id = k.id AND s.status = 'selesai'
          AND s.completed_at >= sqlc.arg(from_ts) AND s.completed_at < sqlc.arg(to_ts))::bigint AS product_value,
       (SELECT coalesce(sum(oi.qty * oi.unit_cost), 0) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id WHERE s.kitchen_id = k.id AND s.status = 'selesai'
          AND s.completed_at >= sqlc.arg(from_ts) AND s.completed_at < sqlc.arg(to_ts))::bigint AS cost_value,
       (SELECT count(*) FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id WHERE s.kitchen_id = k.id AND s.status = 'selesai' AND oi.unit_cost IS NULL
          AND s.completed_at >= sqlc.arg(from_ts) AND s.completed_at < sqlc.arg(to_ts))::int AS items_without_cost,
       coalesce((SELECT string_agg(DISTINCT oi.product_name, ', ') FROM order_items oi JOIN shipments s ON s.id = oi.shipment_id WHERE s.kitchen_id = k.id AND s.status = 'selesai'
          AND oi.unit_cost IS NULL AND s.completed_at >= sqlc.arg(from_ts) AND s.completed_at < sqlc.arg(to_ts)), '')::text AS products_without_cost,
       (SELECT coalesce(sum(r.amount), 0) FROM refunds r WHERE r.kitchen_id = k.id AND r.liable_party = 'dapur' AND r.status = 'ditransfer'
          AND r.transferred_at >= sqlc.arg(from_ts) AND r.transferred_at < sqlc.arg(to_ts))::bigint AS kitchen_refunds,
       coalesce((SELECT string_agg(c.complaint_no, ', ') FROM complaints c JOIN shipments s ON s.id = c.shipment_id
          WHERE s.kitchen_id = k.id AND c.status IN ('baru','diproses')), '')::text AS open_complaints
FROM kitchens k WHERE k.status <> 'nonaktif' OR EXISTS (SELECT 1 FROM payouts p WHERE p.kitchen_id = k.id AND p.period_start = sqlc.arg(period_start))
ORDER BY k.name;

-- name: PayoutsForPeriod :many
SELECT p.*, a.name AS paid_by_name FROM payouts p LEFT JOIN admins a ON a.id = p.paid_by WHERE p.period_start = $1;

-- name: PayoutOrders :many
-- amount = nilai harga jual; cost = nilai harga distributor (hak dapur); cost_complete = false kalau ada item tanpa harga distributor.
SELECT o.order_no, s.id AS shipment_id, max(s.completed_at)::timestamptz AS completed_at, sum(oi.qty * oi.unit_price)::bigint AS amount,
       coalesce(sum(oi.qty * oi.unit_cost), 0)::bigint AS cost, bool_and(oi.unit_cost IS NOT NULL)::bool AS cost_complete, sum(oi.qty)::int AS items
FROM shipments s JOIN orders o ON o.id = s.order_id JOIN order_items oi ON oi.shipment_id = s.id
WHERE s.kitchen_id = sqlc.arg(kitchen_id) AND s.status = 'selesai' AND s.completed_at >= sqlc.arg(from_ts) AND s.completed_at < sqlc.arg(to_ts)
GROUP BY o.order_no, s.id ORDER BY max(s.completed_at) DESC;

-- name: UpsertPayout :one
INSERT INTO payouts (kitchen_id, period_start, period_end, product_value, kitchen_refunds, frosmart_margin, cost_complete, kitchen_due, status, hold_reason, proof_upload_id, paid_by, paid_at)
VALUES (@kitchen_id, @period_start, @period_end, @product_value, @kitchen_refunds, @frosmart_margin, @cost_complete, @kitchen_due, @status, @hold_reason, @proof_upload_id, @paid_by,
        CASE WHEN @status::text = 'dibayar' THEN now() END)
ON CONFLICT (kitchen_id, period_start) DO UPDATE SET product_value = EXCLUDED.product_value, kitchen_refunds = EXCLUDED.kitchen_refunds,
  frosmart_margin = EXCLUDED.frosmart_margin, cost_complete = EXCLUDED.cost_complete, kitchen_due = EXCLUDED.kitchen_due, status = EXCLUDED.status,
  hold_reason = EXCLUDED.hold_reason, proof_upload_id = EXCLUDED.proof_upload_id, paid_by = EXCLUDED.paid_by, paid_at = EXCLUDED.paid_at
RETURNING id;

-- name: GetPayoutStatus :one
SELECT status FROM payouts WHERE kitchen_id = $1 AND period_start = $2;

-- name: DeletePayoutItems :exec
DELETE FROM payout_items WHERE payout_id = $1;

-- name: AddPayoutItem :exec
INSERT INTO payout_items (payout_id, shipment_id, amount) VALUES ($1, $2, $3) ON CONFLICT (shipment_id) DO NOTHING;

-- name: PayoutHistory :many
SELECT p.id, p.period_start, p.period_end, p.paid_at, p.kitchen_due, p.proof_upload_id, k.name AS kitchen_name, coalesce(a.name, '')::text AS paid_by_name
FROM payouts p JOIN kitchens k ON k.id = p.kitchen_id LEFT JOIN admins a ON a.id = p.paid_by
WHERE p.status = 'dibayar' ORDER BY p.paid_at DESC LIMIT 10;

/* ---------- Laporan ---------- */

-- name: ReportSummary :one
SELECT
  (SELECT coalesce(sum(o.total_transfer), 0) FROM orders o WHERE o.paid_at >= sqlc.arg(from_ts) AND o.paid_at < sqlc.arg(to_ts)
     AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id))))::bigint AS paid_sum,
  (SELECT count(*) FROM orders o WHERE o.paid_at >= sqlc.arg(from_ts) AND o.paid_at < sqlc.arg(to_ts)
     AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id))))::int AS paid_count,
  (SELECT count(*) FROM orders o WHERE o.created_at >= sqlc.arg(from_ts) AND o.created_at < sqlc.arg(to_ts)
     AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id))))::int AS created,
  (SELECT count(*) FROM orders o WHERE o.created_at >= sqlc.arg(from_ts) AND o.created_at < sqlc.arg(to_ts) AND o.payment_status IN ('kadaluarsa','dibatalkan')
     AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id))))::int AS cancelled,
  (SELECT count(*) FROM orders o WHERE o.created_at >= sqlc.arg(from_ts) AND o.created_at < sqlc.arg(to_ts) AND o.payment_status IN ('menunggu_pembayaran','menunggu_verifikasi','bukti_ditolak')
     AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id))))::int AS waiting,
  (SELECT coalesce(avg(extract(epoch FROM p.reviewed_at - p.created_at)) / 60, 0) FROM payment_proofs p
     WHERE p.status = 'diterima' AND p.reviewed_at >= sqlc.arg(from_ts) AND p.reviewed_at < sqlc.arg(to_ts))::float8 AS avg_verify,
  (SELECT count(*) FROM payment_proofs p WHERE p.status = 'ditolak' AND p.reviewed_at >= sqlc.arg(from_ts) AND p.reviewed_at < sqlc.arg(to_ts))::int AS rejected;

-- name: ReportRejectReasons :many
SELECT coalesce(reject_reason, 'Lainnya')::text AS reason, count(*)::int AS n FROM payment_proofs
WHERE status = 'ditolak' AND reviewed_at >= sqlc.arg(from_ts) AND reviewed_at < sqlc.arg(to_ts) GROUP BY 1 ORDER BY 2 DESC;

-- name: ReportDaily :many
SELECT (o.paid_at AT TIME ZONE 'Asia/Jakarta')::date AS day, sum(o.total_transfer)::bigint AS total
FROM orders o WHERE o.paid_at >= sqlc.arg(from_ts) AND o.paid_at < sqlc.arg(to_ts)
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id)))
GROUP BY 1 ORDER BY 1;

-- name: ReportOrderStatuses :many
SELECT o.payment_status, array(SELECT s.status FROM shipments s WHERE s.order_id = o.id ORDER BY s.seq)::text[] AS ship_statuses, coalesce(o.cancelled_reason, '')::text AS cancelled_reason
FROM orders o WHERE o.created_at >= sqlc.arg(from_ts) AND o.created_at < sqlc.arg(to_ts)
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id)));

-- name: ReportPerKitchen :many
SELECT k.id, k.name,
       count(DISTINCT s.order_id)::int AS orders,
       coalesce(sum((SELECT sum(oi.qty) FROM order_items oi WHERE oi.shipment_id = s.id)), 0)::int AS items,
       coalesce(sum((SELECT sum(oi.qty * oi.unit_price) FROM order_items oi WHERE oi.shipment_id = s.id)), 0)::bigint AS product_value,
       coalesce(sum((SELECT sum(oi.qty * oi.unit_cost) FROM order_items oi WHERE oi.shipment_id = s.id)), 0)::bigint AS cost_value,
       coalesce(sum((SELECT count(*) FROM order_items oi WHERE oi.shipment_id = s.id AND oi.unit_cost IS NULL)), 0)::int AS items_without_cost,
       coalesce(sum(s.shipping_charged), 0)::bigint AS shipping_charged,
       coalesce(sum(s.courier_cost_actual), 0)::bigint AS courier_actual,
       coalesce(sum(s.shipping_charged) FILTER (WHERE s.courier_cost_actual IS NOT NULL), 0)::bigint AS charged_with_actual
FROM shipments s JOIN orders o ON o.id = s.order_id JOIN kitchens k ON k.id = s.kitchen_id
WHERE o.paid_at >= sqlc.arg(from_ts) AND o.paid_at < sqlc.arg(to_ts) AND s.status <> 'dibatalkan'
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR s.kitchen_id = sqlc.narg(kitchen_id))
GROUP BY k.id, k.name ORDER BY k.name;

-- name: ReportRecentTransfers :many
SELECT o.order_no, o.total_transfer, o.paid_at, u.name AS buyer_name, coalesce(a.name, '')::text AS verified_by,
       coalesce((SELECT ba.bank FROM payment_proofs pp JOIN bank_accounts ba ON ba.id = pp.dest_bank_account_id WHERE pp.order_id = o.id AND pp.status = 'diterima' LIMIT 1), '')::text AS dest_bank
FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN admins a ON a.id = o.verified_by
WHERE o.paid_at >= sqlc.arg(from_ts) AND o.paid_at < sqlc.arg(to_ts)
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR EXISTS (SELECT 1 FROM shipments s WHERE s.order_id = o.id AND s.kitchen_id = sqlc.narg(kitchen_id)))
ORDER BY o.paid_at DESC LIMIT sqlc.arg(lim)::int;

-- name: ReportExportRows :many
-- Satu baris per kiriman pesanan yang dibayar dalam rentang (untuk CSV).
SELECT o.order_no, o.paid_at, o.created_at, o.payment_status, u.name AS buyer_name, k.name AS kitchen_name, s.seq, s.status AS shipment_status,
       (SELECT coalesce(sum(oi.qty * oi.unit_price), 0) FROM order_items oi WHERE oi.shipment_id = s.id)::bigint AS product_value,
       (SELECT coalesce(sum(oi.qty * oi.unit_cost), 0) FROM order_items oi WHERE oi.shipment_id = s.id)::bigint AS cost_value,
       NOT EXISTS (SELECT 1 FROM order_items oi WHERE oi.shipment_id = s.id AND oi.unit_cost IS NULL)::bool AS cost_complete,
       s.shipping_charged, s.courier_cost_actual, o.unique_code, o.total_transfer, coalesce(s.tracking_no, '')::text AS tracking_no
FROM shipments s JOIN orders o ON o.id = s.order_id JOIN users u ON u.id = o.user_id JOIN kitchens k ON k.id = s.kitchen_id
WHERE o.paid_at >= sqlc.arg(from_ts) AND o.paid_at < sqlc.arg(to_ts)
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR s.kitchen_id = sqlc.narg(kitchen_id))
ORDER BY o.paid_at, o.order_no, s.seq;

/* ---------- Akun admin ---------- */

-- name: ListAdmins :many
SELECT id, name, email, role, status, last_login_at, locked_until, created_at FROM admins ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'ops' THEN 1 ELSE 2 END, created_at;

-- name: CreateAdminInvited :one
INSERT INTO admins (name, email, role, status, auth_user_id) VALUES ($1, $2, $3, 'diundang', $4) RETURNING id;

-- name: CreateAdminInvite :exec
INSERT INTO admin_invites (email, role, token_hash, invited_by, expires_at) VALUES ($1, $2, $3, $4, $5);

-- name: SetAdminRole :execrows
UPDATE admins SET role = $2, updated_at = now() WHERE id = $1 AND role <> 'owner';

-- name: SetAdminStatus :execrows
UPDATE admins SET status = $2, updated_at = now() WHERE id = $1 AND role <> 'owner';

-- name: ActivateInvitedAdmin :exec
UPDATE admins SET status = 'aktif', updated_at = now() WHERE id = $1 AND status = 'diundang';

-- name: ListAdminActivityFor :many
SELECT l.id, l.action, l.entity, l.entity_id, l.after, l.at, coalesce(a.name, 'Sistem')::text AS admin_name, l.admin_id
FROM admin_activity_log l LEFT JOIN admins a ON a.id = l.admin_id
WHERE (sqlc.narg(admin_id)::uuid IS NULL OR l.admin_id = sqlc.narg(admin_id))
  AND l.action NOT IN ('auth.login_failed')
ORDER BY l.at DESC LIMIT 50;
