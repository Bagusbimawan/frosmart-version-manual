-- name: GetUserByAuthID :one
SELECT * FROM users WHERE auth_user_id = $1;

-- name: GetAdminByAuthID :one
SELECT * FROM admins WHERE auth_user_id = $1;

-- name: GetAdminByEmail :one
SELECT * FROM admins WHERE email = $1;

-- name: GetAdmin :one
SELECT * FROM admins WHERE id = $1;

-- name: CreateAdminSession :one
INSERT INTO admin_sessions (admin_id, ip, user_agent) VALUES ($1, $2, $3) RETURNING *;

-- name: GetAdminSession :one
SELECT * FROM admin_sessions WHERE id = $1;

-- name: TouchAdminSession :exec
UPDATE admin_sessions SET last_seen_at = now() WHERE id = $1;

-- name: RevokeAdminSession :exec
UPDATE admin_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL;

-- name: GetUser :one
SELECT * FROM users WHERE id = $1;
