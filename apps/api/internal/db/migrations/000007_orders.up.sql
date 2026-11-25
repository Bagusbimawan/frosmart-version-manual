-- Pesanan, item, kiriman per dapur, log suhu, foto, bukti transfer, event.
CREATE TABLE orders (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_no             text        NOT NULL UNIQUE CHECK (order_no ~ '^ORD-[0-9]{6}-[0-9]{4}$'),
    user_id              uuid        NOT NULL REFERENCES users(id),
    address_snapshot     jsonb       NOT NULL,
    subtotal             bigint      NOT NULL CHECK (subtotal >= 0),
    shipping_total       bigint      NOT NULL CHECK (shipping_total >= 0),
    unique_code          int         NOT NULL DEFAULT 0 CHECK (unique_code BETWEEN 0 AND 499),
    total_transfer       bigint      NOT NULL CHECK (total_transfer > 0),
    payment_status       text        NOT NULL DEFAULT 'menunggu_pembayaran' CHECK (payment_status IN (
                            'menunggu_pembayaran','menunggu_verifikasi','bukti_ditolak',
                            'dibayar','kadaluarsa','dibatalkan')),
    pay_deadline         timestamptz NOT NULL,
    deadline_extended    boolean     NOT NULL DEFAULT false,
    paid_at              timestamptz,
    verified_by          uuid        REFERENCES admins(id),
    cancelled_reason     text,
    cancelled_by_type    text        CHECK (cancelled_by_type IN ('sistem','pembeli','admin')),
    completed_at         timestamptz,
    admin_notes          text        NOT NULL DEFAULT '',
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_user_idx ON orders (user_id, created_at DESC);
CREATE INDEX orders_status_idx ON orders (payment_status, pay_deadline);
-- Nominal transfer (total + kode unik) harus unik di antara pesanan yang belum dibayar.
CREATE UNIQUE INDEX orders_unpaid_total_uniq ON orders (total_transfer)
    WHERE payment_status IN ('menunggu_pembayaran','menunggu_verifikasi','bukti_ditolak');

CREATE SEQUENCE order_no_seq;

CREATE TABLE shipments (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id           uuid        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    kitchen_id         uuid        NOT NULL REFERENCES kitchens(id),
    seq                smallint    NOT NULL CHECK (seq > 0),
    status             text        NOT NULL DEFAULT 'menunggu_jadwal' CHECK (status IN (
                          'menunggu_jadwal','dikemas','dikirim','diterima','selesai','bermasalah','dibatalkan')),
    shipping_charged   bigint      NOT NULL CHECK (shipping_charged >= 0),
    ship_weight_grams  int         NOT NULL DEFAULT 0,
    duration_minutes   int         NOT NULL DEFAULT 0,
    ice_gel_packs      smallint    NOT NULL DEFAULT 2,
    courier_cost_actual bigint,
    pickup_at          timestamptz,
    tracking_no        text,
    courier_name       text,
    courier_phone      text,
    eta                timestamptz,
    shipped_at         timestamptz,
    delivered_at       timestamptz,
    delivered_by_type  text        CHECK (delivered_by_type IN ('pembeli','admin')),
    completed_at       timestamptz,
    updated_at         timestamptz NOT NULL DEFAULT now(),
    version            int         NOT NULL DEFAULT 1,
    UNIQUE (order_id, seq)
);
CREATE INDEX shipments_status_idx ON shipments (status);
CREATE INDEX shipments_kitchen_idx ON shipments (kitchen_id);

CREATE TABLE order_items (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id          uuid   NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    shipment_id       uuid   NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
    product_id        uuid   NOT NULL REFERENCES products(id),
    product_name      text   NOT NULL,
    product_image_key text,
    variant_label     text   NOT NULL DEFAULT '',
    unit_price        bigint NOT NULL CHECK (unit_price > 0),
    qty               int    NOT NULL CHECK (qty > 0),
    ship_weight_grams int    NOT NULL DEFAULT 0
);
CREATE INDEX order_items_order_idx ON order_items (order_id);

CREATE TABLE shipment_temp_logs (
    id          bigserial PRIMARY KEY,
    shipment_id uuid         NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
    stage       text         NOT NULL CHECK (stage IN ('jemput','perjalanan','tiba')),
    temp_c      numeric(4,1) NOT NULL,
    recorded_by uuid         REFERENCES admins(id),
    at          timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE shipment_photos (
    id          bigserial PRIMARY KEY,
    shipment_id uuid        NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
    kind        text        NOT NULL CHECK (kind IN ('dapur_segel','di_box','serah','diterima')),
    upload_id   uuid        NOT NULL REFERENCES uploads(id),
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payment_proofs (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id       uuid        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    upload_id      uuid        NOT NULL REFERENCES uploads(id),
    sender_bank    text        NOT NULL,
    sender_name    text        NOT NULL,
    amount_claimed bigint      NOT NULL CHECK (amount_claimed > 0),
    status         text        NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','diterima','ditolak')),
    reject_reason  text,
    reject_note    text,
    mutation_checked boolean   NOT NULL DEFAULT false,
    reviewed_by    uuid        REFERENCES admins(id),
    reviewed_at    timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_proofs_status_idx ON payment_proofs (status, created_at);

CREATE TABLE order_events (
    id          bigserial PRIMARY KEY,
    order_id    uuid        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    shipment_id uuid        REFERENCES shipments(id),
    actor_type  text        NOT NULL CHECK (actor_type IN ('sistem','pembeli','admin')),
    actor_id    uuid,
    type        text        NOT NULL,
    message     text        NOT NULL,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events (order_id, at);
