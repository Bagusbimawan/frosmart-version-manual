-- Autentikasi sendiri (pengganti Supabase Auth). auth_accounts.id = users.auth_user_id / admins.auth_user_id.
CREATE TABLE auth_accounts (
    id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    email               citext      UNIQUE,
    phone               text        UNIQUE,
    password_hash       text        NOT NULL,
    meta                jsonb       NOT NULL DEFAULT '{}',
    password_changed_at timestamptz NOT NULL DEFAULT now(),
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),
    CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

-- Refresh token berotasi: yang disimpan hanya hash SHA-256. prev_hash dipakai mendeteksi token lama
-- yang dipakai ulang (tanda dicuri) → sesi dicabut.
CREATE TABLE auth_sessions (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id   uuid        NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
    refresh_hash bytea       NOT NULL UNIQUE,
    prev_hash    bytea,
    expires_at   timestamptz NOT NULL,
    revoked_at   timestamptz,
    rotated_at   timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_account_idx ON auth_sessions (account_id);
CREATE INDEX auth_sessions_prev_idx ON auth_sessions (prev_hash) WHERE prev_hash IS NOT NULL;

-- Token reset sandi / undangan admin: sekali pakai, 30 menit (atau 72 jam untuk undangan).
CREATE TABLE auth_recovery (
    jti        uuid        PRIMARY KEY,
    account_id uuid        NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    used_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE auth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_recovery ENABLE ROW LEVEL SECURITY;
