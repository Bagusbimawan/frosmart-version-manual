-- Pembeli. Sandi, refresh token, dan reset sandi dikelola Supabase Auth (auth_user_id).
CREATE TABLE users (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id        uuid        UNIQUE,
    name                text        NOT NULL,
    phone               text        NOT NULL UNIQUE CHECK (phone ~ '^62[0-9]{8,13}$'),
    email               citext      UNIQUE,
    status              text        NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','diblokir')),
    blocked_reason      text,
    refund_bank_name    text,
    refund_account_no   text,
    refund_account_name text,
    notif_prefs         jsonb       NOT NULL DEFAULT '{"in_app":true,"whatsapp":true,"email":false}',
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE addresses (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label         text        NOT NULL,
    recipient     text        NOT NULL,
    phone         text        NOT NULL,
    city_id       bigint      NOT NULL REFERENCES cities(id),
    district      text        NOT NULL DEFAULT '',
    postal_code   text        NOT NULL DEFAULT '',
    address       text        NOT NULL,
    courier_note  text        NOT NULL DEFAULT '',
    is_default    boolean     NOT NULL DEFAULT false,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX addresses_user_idx ON addresses (user_id);
CREATE UNIQUE INDEX addresses_one_default_idx ON addresses (user_id) WHERE is_default;
