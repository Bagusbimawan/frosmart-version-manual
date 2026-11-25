-- Admin: identitas & sandi di Supabase Auth, peran dan kunci akun di sini.
CREATE TABLE admins (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id    uuid        UNIQUE,
    name            text        NOT NULL,
    email           citext      NOT NULL UNIQUE,
    role            text        NOT NULL CHECK (role IN ('owner','ops','catalog')),
    status          text        NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','nonaktif','diundang')),
    failed_attempts int         NOT NULL DEFAULT 0,
    locked_until    timestamptz,
    totp_secret     text,
    totp_enabled    boolean     NOT NULL DEFAULT false,
    last_login_at   timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Sesi admin: dipakai untuk keluar otomatis setelah 8 jam tidak aktif.
CREATE TABLE admin_sessions (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id     uuid        NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    ip           inet,
    user_agent   text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    revoked_at   timestamptz
);
CREATE INDEX admin_sessions_admin_idx ON admin_sessions (admin_id);

CREATE TABLE admin_invites (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email       citext      NOT NULL,
    role        text        NOT NULL CHECK (role IN ('owner','ops','catalog')),
    token_hash  text        NOT NULL UNIQUE,
    invited_by  uuid        REFERENCES admins(id),
    expires_at  timestamptz NOT NULL,
    accepted_at timestamptz,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_activity_log (
    id        bigserial PRIMARY KEY,
    admin_id  uuid        REFERENCES admins(id),
    action    text        NOT NULL,
    entity    text        NOT NULL,
    entity_id text,
    before    jsonb,
    after     jsonb,
    ip        inet,
    at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_activity_log_at_idx ON admin_activity_log (at DESC);
CREATE INDEX admin_activity_log_entity_idx ON admin_activity_log (entity, entity_id);

ALTER TABLE settings ADD CONSTRAINT settings_updated_by_fk FOREIGN KEY (updated_by) REFERENCES admins(id);
