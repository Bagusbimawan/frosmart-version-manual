-- Fondasi: ekstensi, kota, pengaturan, rekening, hari libur, upload.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE cities (
    id              bigserial PRIMARY KEY,
    name            text        NOT NULL UNIQUE,
    slug            text        NOT NULL UNIQUE,
    active          boolean     NOT NULL DEFAULT true,
    inactive_reason text,
    created_at      timestamptz NOT NULL DEFAULT now()
);

-- Pengaturan key/value: batas transfer, jam verifikasi, auto-complete, kode unik, template WA, aturan ongkir.
CREATE TABLE settings (
    key        text PRIMARY KEY,
    value      jsonb       NOT NULL,
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Rekening tujuan transfer. Tidak pernah di-hardcode; diisi Pemilik lewat panel.
CREATE TABLE bank_accounts (
    id           bigserial PRIMARY KEY,
    bank         text        NOT NULL,
    account_no   text        NOT NULL,
    account_name text        NOT NULL,
    sort_order   int         NOT NULL DEFAULT 1,
    active       boolean     NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE holidays (
    id         bigserial PRIMARY KEY,
    day        date        NOT NULL UNIQUE,
    note       text        NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Semua file di object storage. owner_type: user | admin | system.
CREATE TABLE uploads (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    bucket       text        NOT NULL,
    object_key   text        NOT NULL UNIQUE,
    purpose      text        NOT NULL CHECK (purpose IN (
                    'payment_proof','shipment_photo','complaint_photo','refund_proof',
                    'payout_proof','product_image','review_photo','kitchen_doc','avatar')),
    mime         text        NOT NULL,
    size_bytes   bigint      NOT NULL CHECK (size_bytes > 0),
    owner_type   text        NOT NULL CHECK (owner_type IN ('user','admin','system')),
    owner_id     uuid,
    is_private   boolean     NOT NULL DEFAULT true,
    status       text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    confirmed_at timestamptz
);
CREATE INDEX uploads_owner_idx ON uploads (owner_type, owner_id);
