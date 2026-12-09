-- name: SetAdminLoginState :exec
UPDATE admins SET failed_attempts = $2, locked_until = $3, updated_at = now() WHERE id = $1;

-- name: MarkAdminLogin :exec
UPDATE admins SET failed_attempts = 0, locked_until = NULL, last_login_at = now(),
       auth_user_id = coalesce(auth_user_id, sqlc.narg(auth_user_id)), updated_at = now()
WHERE id = $1;

-- name: RevokeAdminSessionsFor :exec
UPDATE admin_sessions SET revoked_at = now() WHERE admin_id = $1 AND revoked_at IS NULL;

/* ---------- Verifikasi pembayaran ---------- */

-- name: ListProofsAdmin :many
SELECT pp.id, o.order_no, u.name AS buyer_name, o.total_transfer, pp.amount_claimed, pp.created_at,
       pp.status, pp.reviewed_at, pp.sender_bank, pp.sender_name, ba.bank AS dest_bank,
       (SELECT count(*) FROM shipments s WHERE s.order_id = o.id)::int AS ship_count
FROM payment_proofs pp
JOIN orders o ON o.id = pp.order_id
JOIN users u ON u.id = o.user_id
LEFT JOIN bank_accounts ba ON ba.id = pp.dest_bank_account_id
WHERE pp.status = sqlc.arg(status)
  AND (sqlc.arg(q)::text = ''
       OR o.order_no ILIKE '%' || sqlc.arg(q) || '%'
       OR u.name ILIKE '%' || sqlc.arg(q) || '%'
       OR (regexp_replace(sqlc.arg(q), '\D', '', 'g') <> '' AND (
            o.total_transfer::text = regexp_replace(sqlc.arg(q), '\D', '', 'g')
            OR pp.amount_claimed::text = regexp_replace(sqlc.arg(q), '\D', '', 'g'))))
  AND (sqlc.narg(bank_id)::bigint IS NULL OR pp.dest_bank_account_id = sqlc.narg(bank_id))
  AND (sqlc.arg(status) <> 'menunggu' OR o.payment_status = 'menunggu_verifikasi')
ORDER BY
  CASE WHEN sqlc.arg(status) = 'menunggu' AND NOT sqlc.arg(newest)::bool THEN pp.created_at END ASC,
  coalesce(pp.reviewed_at, pp.created_at) DESC
LIMIT 100;

-- name: CountWaitingProofs :one
SELECT count(*)::int AS n, coalesce(min(pp.created_at), now())::timestamptz AS oldest
FROM payment_proofs pp JOIN orders o ON o.id = pp.order_id
WHERE pp.status = 'menunggu' AND o.payment_status = 'menunggu_verifikasi';

-- name: LatestProofIDForOrder :one
SELECT pp.id FROM payment_proofs pp JOIN orders o ON o.id = pp.order_id
WHERE o.order_no = $1 AND pp.status <> 'diganti'
ORDER BY pp.created_at DESC LIMIT 1;

-- name: GetProofAdmin :one
SELECT pp.id, pp.status, pp.sender_bank, pp.sender_name, pp.amount_claimed, pp.created_at, pp.reviewed_at,
       pp.reject_reason, pp.reject_note, pp.mutation_checked, pp.upload_id, pp.dest_bank_account_id,
       u2.mime, ba.bank AS dest_bank,
       o.id AS order_id, o.order_no, o.total_transfer, o.subtotal, o.shipping_total, o.unique_code,
       o.payment_status, o.pay_deadline, o.created_at AS order_created_at, o.paid_at,
       u.id AS user_id, u.name AS buyer_name, u.phone AS buyer_phone,
       (SELECT count(*) FROM shipments s WHERE s.order_id = o.id)::int AS ship_count,
       ra.name AS reviewed_by_name
FROM payment_proofs pp
JOIN orders o ON o.id = pp.order_id
JOIN users u ON u.id = o.user_id
JOIN uploads u2 ON u2.id = pp.upload_id
LEFT JOIN bank_accounts ba ON ba.id = pp.dest_bank_account_id
LEFT JOIN admins ra ON ra.id = pp.reviewed_by
WHERE pp.id = $1;

-- name: LockProof :one
SELECT pp.id, pp.status, pp.order_id FROM payment_proofs pp WHERE pp.id = $1 FOR UPDATE;

-- name: LockOrderByID :one
SELECT * FROM orders WHERE id = $1 FOR UPDATE;

-- name: AcceptProof :exec
UPDATE payment_proofs SET status = 'diterima', mutation_checked = true, reviewed_by = $2, reviewed_at = now()
WHERE id = $1;

-- name: RejectProof :exec
UPDATE payment_proofs SET status = 'ditolak', reject_reason = $2, reject_note = $3, reviewed_by = $4, reviewed_at = now()
WHERE id = $1;

-- name: ReopenProof :exec
UPDATE payment_proofs SET status = 'menunggu', mutation_checked = false, reviewed_by = NULL, reviewed_at = NULL
WHERE id = $1;

-- name: MarkOrderPaid :exec
UPDATE orders SET payment_status = 'dibayar', paid_at = now(), verified_by = $2, accepted_event_id = $3, updated_at = now()
WHERE id = $1;

-- name: UnmarkOrderPaid :exec
UPDATE orders SET payment_status = 'menunggu_verifikasi', paid_at = NULL, verified_by = NULL, accepted_event_id = NULL, updated_at = now()
WHERE id = $1;

-- name: DeleteEventNotifications :exec
DELETE FROM notifications WHERE order_event_id = $1;

-- name: CountShipmentsMoved :one
SELECT count(*)::int FROM shipments WHERE order_id = $1 AND status NOT IN ('menunggu_jadwal');

-- name: InsertWaLog :one
INSERT INTO wa_logs (admin_id, template_key, to_phone, text, entity, entity_id)
VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, opened_at;

-- name: ListWaLogs :many
SELECT w.id, w.template_key, w.to_phone, w.opened_at, a.name AS admin_name
FROM wa_logs w JOIN admins a ON a.id = w.admin_id
WHERE w.entity = $1 AND w.entity_id = $2
ORDER BY w.opened_at DESC LIMIT 20;

/* ---------- Dashboard ---------- */

-- name: DashboardCounts :one
SELECT
  (SELECT count(*) FROM shipments s JOIN orders o ON o.id = s.order_id
     WHERE o.payment_status = 'dibayar' AND s.status = 'menunggu_jadwal')::int AS need_courier,
  (SELECT count(*) FROM shipments s WHERE s.status = 'dikirim')::int AS in_transit,
  (SELECT count(*) FROM shipments s WHERE s.status = 'dikirim'
     AND NOT EXISTS (SELECT 1 FROM shipment_temp_logs t WHERE t.shipment_id = s.id AND t.stage = 'perjalanan'))::int AS in_transit_no_temp,
  (SELECT coalesce(sum(o1.total_transfer), 0) FROM orders o1 WHERE o1.paid_at >= sqlc.arg(day_start))::bigint AS paid_today_sum,
  (SELECT count(*) FROM orders o2 WHERE o2.paid_at >= sqlc.arg(day_start))::int AS paid_today_count,
  (SELECT count(*) FROM orders o3 WHERE o3.created_at >= sqlc.arg(day_start))::int AS new_orders_today,
  (SELECT coalesce(avg(extract(epoch FROM p1.reviewed_at - p1.created_at)) / 60, 0) FROM payment_proofs p1
     WHERE p1.reviewed_at >= sqlc.arg(day_start) AND p1.status IN ('diterima','ditolak'))::float8 AS avg_verify_minutes,
  (SELECT count(*) FROM complaints c1 WHERE c1.status IN ('baru','diproses'))::int AS open_complaints,
  coalesce((SELECT min(c2.due_at) FROM complaints c2 WHERE c2.status IN ('baru','diproses')), 'epoch'::timestamptz)::timestamptz AS complaint_due,
  (SELECT count(*) FROM kitchen_applications WHERE stage = 'pengajuan')::int AS new_applications,
  (SELECT count(*) FROM reviews WHERE status = 'tinjau')::int AS reviews_pending;

-- name: DashboardQueue :many
-- Antrean tindakan: bukti menunggu, kiriman perlu kurir, dikirim tanpa suhu transit, batas bayar < 2 jam.
SELECT * FROM (
  SELECT 'cek_bukti'::text AS kind, o.order_no, u.name AS buyer_name, u.phone AS buyer_phone, o.total_transfer, pp.created_at AS at, o.pay_deadline, 0::int AS seq
  FROM payment_proofs pp JOIN orders o ON o.id = pp.order_id JOIN users u ON u.id = o.user_id
  WHERE pp.status = 'menunggu' AND o.payment_status = 'menunggu_verifikasi'
  UNION ALL
  SELECT 'atur_kirim', o.order_no, u.name, u.phone, o.total_transfer, coalesce(o.paid_at, o.updated_at), o.pay_deadline, s.seq::int
  FROM shipments s JOIN orders o ON o.id = s.order_id JOIN users u ON u.id = o.user_id
  WHERE o.payment_status = 'dibayar' AND s.status = 'menunggu_jadwal'
  UNION ALL
  SELECT 'isi_suhu', o.order_no, u.name, u.phone, o.total_transfer, coalesce(s.shipped_at, s.updated_at), o.pay_deadline, s.seq::int
  FROM shipments s JOIN orders o ON o.id = s.order_id JOIN users u ON u.id = o.user_id
  WHERE s.status = 'dikirim' AND NOT EXISTS (SELECT 1 FROM shipment_temp_logs t WHERE t.shipment_id = s.id AND t.stage = 'perjalanan')
  UNION ALL
  SELECT 'ingatkan_bayar', o.order_no, u.name, u.phone, o.total_transfer, o.created_at, o.pay_deadline, 0
  FROM orders o JOIN users u ON u.id = o.user_id
  WHERE o.payment_status IN ('menunggu_pembayaran','bukti_ditolak') AND o.pay_deadline < now() + interval '2 hours' AND o.pay_deadline > now()
) q
ORDER BY CASE kind WHEN 'cek_bukti' THEN 1 WHEN 'atur_kirim' THEN 2 WHEN 'isi_suhu' THEN 3 ELSE 4 END, at NULLS LAST
LIMIT sqlc.arg(lim)::int;

-- name: PickupsToday :many
-- Jadwal jemput hari ini per dapur + kiriman (pesanan dibayar) yang belum dikirim.
SELECT k.id, k.name, ci.name AS city, ps.pickup_at,
       count(s.id) FILTER (WHERE s.status IN ('menunggu_jadwal','dikemas'))::int AS packages,
       count(s.id) FILTER (WHERE s.status = 'menunggu_jadwal')::int AS not_booked,
       count(s.id) FILTER (WHERE s.status = 'dikemas' AND s.tracking_no IS NOT NULL)::int AS with_resi,
       count(s.id) FILTER (WHERE s.status = 'dikemas')::int AS packed
FROM pickup_schedules ps
JOIN kitchens k ON k.id = ps.kitchen_id AND k.status <> 'nonaktif'
JOIN cities ci ON ci.id = k.city_id
LEFT JOIN shipments s ON s.kitchen_id = k.id AND s.status IN ('menunggu_jadwal','dikemas')
     AND EXISTS (SELECT 1 FROM orders o WHERE o.id = s.order_id AND o.payment_status = 'dibayar')
WHERE ps.weekday = sqlc.arg(weekday)::smallint
GROUP BY k.id, k.name, ci.name, ps.pickup_at
ORDER BY ps.pickup_at, k.name;

-- name: AdminBadges :one
SELECT
  (SELECT count(*) FROM payment_proofs pp JOIN orders o ON o.id = pp.order_id
     WHERE pp.status = 'menunggu' AND o.payment_status = 'menunggu_verifikasi')::int AS verify,
  (SELECT count(*) FROM payment_proofs pp JOIN orders o ON o.id = pp.order_id
     WHERE pp.status = 'menunggu' AND o.payment_status = 'menunggu_verifikasi' AND pp.created_at < now() - make_interval(mins => sqlc.arg(stale_minutes)::int))::int AS verify_stale,
  (SELECT count(*) FROM shipments s JOIN orders o ON o.id = s.order_id
     WHERE o.payment_status = 'dibayar' AND s.status IN ('menunggu_jadwal','dikemas'))::int AS orders,
  (SELECT count(*) FROM complaints WHERE status IN ('baru','diproses'))::int AS complaints,
  (SELECT count(*) FROM kitchen_applications WHERE stage = 'pengajuan')::int AS applications,
  (SELECT count(*) FROM reviews WHERE status = 'tinjau')::int AS reviews,
  (SELECT count(*) FROM product_submissions WHERE status = 'menunggu')::int AS submissions,
  (SELECT count(*) FROM payout_requests WHERE status = 'diajukan')::int AS payout_requests,
  (SELECT count(*) FROM kitchens WHERE profile_submitted_at IS NOT NULL)::int AS kitchen_profiles,
  (SELECT count(*) FROM shipments WHERE kitchen_issue IS NOT NULL AND kitchen_issue_resolved_at IS NULL AND status NOT IN ('selesai','dibatalkan'))::int AS kitchen_issues;
