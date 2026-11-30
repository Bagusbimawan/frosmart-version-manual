-- name: ClaimDeliveries :many
-- Ambil antrean yang jatuh tempo. next_at digeser dulu supaya tidak diambil dua kali kalau worker mati di tengah jalan.
UPDATE notification_deliveries d
   SET attempts = d.attempts + 1, next_at = now() + interval '5 minutes'
 WHERE d.id IN (
       SELECT x.id FROM notification_deliveries x
        WHERE x.status = 'antre' AND x.next_at <= now()
        ORDER BY x.id
        LIMIT $1
          FOR UPDATE SKIP LOCKED)
RETURNING d.id, d.notification_id, d.channel, d.attempts, d.created_at;

-- name: GetDeliveryContext :one
SELECT n.id, n.kind, n.title, n.body, n.link, n.created_at,
       u.name AS user_name, u.phone AS user_phone, u.email AS user_email, u.status AS user_status, u.notif_prefs,
       o.order_no
  FROM notifications n
  JOIN users u ON u.id = n.user_id
  LEFT JOIN order_events e ON e.id = n.order_event_id
  LEFT JOIN orders o ON o.id = e.order_id
 WHERE n.id = $1;

-- name: FinishDelivery :exec
UPDATE notification_deliveries
   SET status = $2, recipient = $3, error = $4,
       sent_at = CASE WHEN $2 = 'terkirim' THEN now() ELSE sent_at END
 WHERE id = $1;

-- name: RetryDelivery :exec
UPDATE notification_deliveries SET recipient = $2, error = $3, next_at = $4 WHERE id = $1;

-- name: ListRecentDeliveries :many
SELECT d.id, d.channel, d.status, d.recipient, d.attempts, d.error, d.sent_at, d.created_at,
       n.title, o.order_no
  FROM notification_deliveries d
  JOIN notifications n ON n.id = d.notification_id
  LEFT JOIN order_events e ON e.id = n.order_event_id
  LEFT JOIN orders o ON o.id = e.order_id
 ORDER BY d.id DESC
 LIMIT $1;

-- name: DeliveryStats :many
SELECT channel, status, count(*)::int AS n
  FROM notification_deliveries
 WHERE created_at >= $1
 GROUP BY channel, status;

-- name: ListOrderDeliveries :many
SELECT d.notification_id, d.channel, d.status, d.error, d.sent_at
  FROM notification_deliveries d
  JOIN notifications n ON n.id = d.notification_id
  JOIN order_events e ON e.id = n.order_event_id
 WHERE e.order_id = $1
 ORDER BY d.id;
