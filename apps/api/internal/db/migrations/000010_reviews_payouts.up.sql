CREATE TABLE reviews (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_item_id   uuid        NOT NULL UNIQUE REFERENCES order_items(id),
    product_id      uuid        NOT NULL REFERENCES products(id),
    user_id         uuid        NOT NULL REFERENCES users(id),
    rating          smallint    NOT NULL CHECK (rating BETWEEN 1 AND 5),
    tags            text[]      NOT NULL DEFAULT '{}',
    body            text        NOT NULL DEFAULT '',
    photo_upload_ids uuid[]     NOT NULL DEFAULT '{}',
    status          text        NOT NULL DEFAULT 'tinjau' CHECK (status IN ('tinjau','tayang','disembunyikan')),
    flag_reason     text,
    admin_reply     text,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_product_idx ON reviews (product_id, status);

-- Pencairan mingguan (Senin–Minggu). potongan dihitung dari kitchens.revenue_share_config;
-- selama konfigurasi kosong, potongan = 0 dan UI menampilkan [SKEMA BAGI HASIL].
CREATE TABLE payouts (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kitchen_id       uuid        NOT NULL REFERENCES kitchens(id),
    period_start     date        NOT NULL,
    period_end       date        NOT NULL,
    product_value    bigint      NOT NULL DEFAULT 0,
    kitchen_refunds  bigint      NOT NULL DEFAULT 0,
    deduction        bigint      NOT NULL DEFAULT 0,
    deduction_configured boolean NOT NULL DEFAULT false,
    kitchen_due      bigint      NOT NULL DEFAULT 0,
    status           text        NOT NULL DEFAULT 'siap' CHECK (status IN ('siap','ditahan','dibayar')),
    hold_reason      text,
    proof_upload_id  uuid        REFERENCES uploads(id),
    paid_by          uuid        REFERENCES admins(id),
    paid_at          timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (kitchen_id, period_start)
);

CREATE TABLE payout_items (
    id          bigserial PRIMARY KEY,
    payout_id   uuid   NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
    shipment_id uuid   NOT NULL UNIQUE REFERENCES shipments(id),
    amount      bigint NOT NULL
);

-- Semua tabel hanya diakses API Go (peran pemilik tabel). Kunci akses PostgREST/anon Supabase.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;
