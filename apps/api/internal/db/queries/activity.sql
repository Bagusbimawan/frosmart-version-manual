-- name: LogAdminActivity :exec
INSERT INTO admin_activity_log (admin_id, action, entity, entity_id, before, after, ip)
VALUES ($1, $2, $3, $4, $5, $6, $7);

-- name: ListAdminActivity :many
SELECT l.*, a.name AS admin_name
FROM admin_activity_log l LEFT JOIN admins a ON a.id = l.admin_id
ORDER BY l.at DESC
LIMIT $1 OFFSET $2;
