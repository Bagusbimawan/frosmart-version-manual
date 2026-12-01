-- name: CreateUpload :one
INSERT INTO uploads (bucket, object_key, purpose, mime, size_bytes, owner_type, owner_id, is_private)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: GetUploadByKey :one
SELECT * FROM uploads WHERE object_key = $1;

-- name: GetUpload :one
SELECT * FROM uploads WHERE id = $1;

-- name: ConfirmUpload :one
UPDATE uploads SET status = 'confirmed', size_bytes = $2, confirmed_at = now()
WHERE id = $1 AND status = 'pending'
RETURNING *;

-- name: DeleteStalePendingUploads :many
DELETE FROM uploads WHERE status = 'pending' AND created_at < $1
RETURNING bucket, object_key;

-- name: GetPublicUploadByKey :one
-- Hanya file publik (foto produk) yang boleh disajikan GET /media.
SELECT mime, size_bytes FROM uploads
WHERE bucket = $1 AND object_key = $2 AND is_private = false AND status = 'confirmed';
