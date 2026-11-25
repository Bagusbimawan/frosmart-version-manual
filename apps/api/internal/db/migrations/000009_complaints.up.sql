CREATE SEQUENCE complaint_no_seq;

CREATE TABLE complaints (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_no    text         NOT NULL UNIQUE,
    order_id        uuid         NOT NULL REFERENCES orders(id),
    shipment_id     uuid         NOT NULL REFERENCES shipments(id),
    user_id         uuid         NOT NULL REFERENCES users(id),
    category        text         NOT NULL,
    message         text         NOT NULL,
    temp_reported_c numeric(4,1),
    affected_item_ids uuid[]     NOT NULL DEFAULT '{}',
    status          text         NOT NULL DEFAULT 'baru' CHECK (status IN ('baru','diproses','selesai','ditolak')),
    decision        text         CHECK (decision IN ('refund_penuh','refund_sebagian','kirim_ulang','tolak')),
    liable_party    text         CHECK (liable_party IN ('mitra_logistik','dapur','frosmart')),
    cause           text,
    decision_note   text,
    decided_by      uuid         REFERENCES admins(id),
    decided_at      timestamptz,
    due_at          timestamptz  NOT NULL,
    closed_at       timestamptz,
    created_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX complaints_status_idx ON complaints (status, due_at);

CREATE TABLE complaint_photos (
    id           bigserial PRIMARY KEY,
    complaint_id uuid NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
    upload_id    uuid NOT NULL REFERENCES uploads(id)
);

CREATE TABLE refunds (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    complaint_id      uuid        REFERENCES complaints(id),
    order_id          uuid        NOT NULL REFERENCES orders(id),
    amount            bigint      NOT NULL CHECK (amount > 0),
    liable_party      text        NOT NULL CHECK (liable_party IN ('mitra_logistik','dapur','frosmart')),
    kitchen_id        uuid        REFERENCES kitchens(id),
    to_account        jsonb       NOT NULL,
    proof_upload_id   uuid        REFERENCES uploads(id),
    mutation_checked  boolean     NOT NULL DEFAULT false,
    status            text        NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','ditransfer')),
    created_by        uuid        REFERENCES admins(id),
    transferred_by    uuid        REFERENCES admins(id),
    transferred_at    timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now()
);
