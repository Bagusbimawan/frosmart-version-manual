-- name: CreateAuthAccount :one
INSERT INTO auth_accounts (email, phone, password_hash, meta)
VALUES (sqlc.narg(email), sqlc.narg(phone), sqlc.arg(password_hash), sqlc.arg(meta))
RETURNING id, email, phone;

-- name: GetAuthAccountByEmail :one
SELECT * FROM auth_accounts WHERE email = sqlc.arg(email);

-- name: GetAuthAccountByPhone :one
SELECT * FROM auth_accounts WHERE phone = sqlc.arg(phone);

-- name: GetAuthAccount :one
SELECT * FROM auth_accounts WHERE id = $1;

-- name: UpdateAuthPassword :exec
UPDATE auth_accounts SET password_hash = $2, password_changed_at = now(), updated_at = now() WHERE id = $1;

-- name: UpdateAuthIdentity :exec
UPDATE auth_accounts
   SET email = COALESCE(sqlc.narg(email), email),
       phone = COALESCE(sqlc.narg(phone), phone),
       updated_at = now()
 WHERE id = sqlc.arg(id);

-- name: DeleteAuthAccount :exec
DELETE FROM auth_accounts WHERE id = $1;

-- name: CreateAuthSession :one
INSERT INTO auth_sessions (account_id, refresh_hash, expires_at) VALUES ($1, $2, $3) RETURNING id;

-- name: RotateAuthSession :one
-- Atomik: hanya token yang masih berlaku yang bisa diputar, dan hanya sekali.
UPDATE auth_sessions
   SET prev_hash = refresh_hash, refresh_hash = sqlc.arg(new_hash), rotated_at = now(), expires_at = sqlc.arg(expires_at)
 WHERE refresh_hash = sqlc.arg(old_hash) AND revoked_at IS NULL AND expires_at > now()
RETURNING id, account_id;

-- name: GetAuthSessionByPrevHash :one
SELECT id, rotated_at FROM auth_sessions WHERE prev_hash = $1 AND revoked_at IS NULL;

-- name: RevokeAuthSession :exec
UPDATE auth_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL;

-- name: RevokeAuthSessionsForAccount :exec
UPDATE auth_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL;

-- name: DeleteStaleAuthSessions :exec
DELETE FROM auth_sessions WHERE expires_at < now() - interval '1 day' OR revoked_at < now() - interval '1 day';

-- name: CreateAuthRecovery :exec
INSERT INTO auth_recovery (jti, account_id, expires_at) VALUES ($1, $2, $3);

-- name: UseAuthRecovery :one
UPDATE auth_recovery SET used_at = now()
 WHERE jti = $1 AND used_at IS NULL AND expires_at > now()
RETURNING account_id;

-- name: GetAuthIdentity :one
SELECT * FROM auth_identities WHERE provider = $1 AND subject = $2;

-- name: CreateAuthIdentity :exec
INSERT INTO auth_identities (provider, subject, account_id, email, name, last_login_at)
VALUES ($1, $2, $3, $4, $5, now());

-- name: TouchAuthIdentity :exec
UPDATE auth_identities SET last_login_at = now(), email = $3, name = $4 WHERE provider = $1 AND subject = $2;

-- name: ListAuthIdentities :many
SELECT provider, email, created_at FROM auth_identities WHERE account_id = $1 ORDER BY created_at;
