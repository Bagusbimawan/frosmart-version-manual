-- Dapur mitra, jadwal jemput, pengajuan kemitraan, tarif ongkir.
CREATE TABLE kitchens (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name                 text        NOT NULL,
    slug                 text        NOT NULL UNIQUE,
    pic_name             text        NOT NULL,
    pic_phone            text        NOT NULL,
    city_id              bigint      NOT NULL REFERENCES cities(id),
    pickup_address       text        NOT NULL,
    status               text        NOT NULL DEFAULT 'uji_kirim' CHECK (status IN ('uji_kirim','aktif','nonaktif')),
    -- Rekening pencairan dapur. NULL = belum diisi (tampil [BANK · NO. REKENING · A.N.]).
    payout_bank          text,
    payout_account_no    text,
    payout_account_name  text,
    -- Skema bagi hasil BELUM DITENTUKAN pemilik. Jangan isi persen apa pun di kode/seed.
    revenue_share_note   text,
    revenue_share_config jsonb,
    story                text        NOT NULL DEFAULT '',
    certificates         jsonb       NOT NULL DEFAULT '[]',
    cover_upload_id      uuid        REFERENCES uploads(id),
    since                date,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);

-- weekday: 1 = Senin … 7 = Minggu (ISO).
CREATE TABLE pickup_schedules (
    id         bigserial PRIMARY KEY,
    kitchen_id uuid    NOT NULL REFERENCES kitchens(id) ON DELETE CASCADE,
    weekday    smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
    pickup_at  time     NOT NULL,
    UNIQUE (kitchen_id, weekday)
);

CREATE TABLE kitchen_applications (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kitchen_name     text        NOT NULL,
    owner_name       text        NOT NULL,
    phone            text        NOT NULL,
    area             text        NOT NULL,
    city_name        text        NOT NULL,
    categories       text[]      NOT NULL DEFAULT '{}',
    capacity         text        NOT NULL DEFAULT '',
    pirt_status      text        NOT NULL DEFAULT '',
    halal_status     text        NOT NULL DEFAULT '',
    photo_upload_ids uuid[]      NOT NULL DEFAULT '{}',
    message          text        NOT NULL DEFAULT '',
    stage            text        NOT NULL DEFAULT 'pengajuan'
                     CHECK (stage IN ('pengajuan','dihubungi','cek_dapur','uji_kirim','aktif','ditolak')),
    checklist        jsonb       NOT NULL DEFAULT '{}',
    notes            text        NOT NULL DEFAULT '',
    rejected_reason  text,
    kitchen_id       uuid        REFERENCES kitchens(id),
    submitted_at     timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Tarif per kiriman (kota asal dapur → kota tujuan) untuk berat ≤ batas di settings.
CREATE TABLE shipping_rates (
    id                bigserial PRIMARY KEY,
    origin_city_id    bigint      NOT NULL REFERENCES cities(id),
    dest_city_id      bigint      NOT NULL REFERENCES cities(id),
    price             bigint      NOT NULL CHECK (price >= 0),
    courier_cost_min  bigint      NOT NULL DEFAULT 0,
    courier_cost_max  bigint      NOT NULL DEFAULT 0,
    duration_minutes  int         NOT NULL CHECK (duration_minutes > 0),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    UNIQUE (origin_city_id, dest_city_id)
);
