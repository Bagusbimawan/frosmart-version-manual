-- Login dengan Google untuk pembeli (8 Des 2026). Satu identitas Google (sub) tertaut ke satu auth_accounts.
CREATE TABLE auth_identities (
    provider      text        NOT NULL CHECK (provider IN ('google')),
    subject       text        NOT NULL,
    account_id    uuid        NOT NULL REFERENCES auth_accounts(id) ON DELETE CASCADE,
    email         citext,
    name          text        NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now(),
    last_login_at timestamptz,
    PRIMARY KEY (provider, subject)
);
CREATE INDEX auth_identities_account_idx ON auth_identities (account_id);
ALTER TABLE auth_identities ENABLE ROW LEVEL SECURITY;
