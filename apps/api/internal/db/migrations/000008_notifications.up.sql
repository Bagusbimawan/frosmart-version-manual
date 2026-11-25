CREATE TABLE notifications (
    id         bigserial PRIMARY KEY,
    user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    order_event_id bigint  REFERENCES order_events(id) ON DELETE SET NULL,
    kind       text        NOT NULL CHECK (kind IN ('pesanan','pembayaran','pengiriman','promo','sistem')),
    title      text        NOT NULL,
    body       text        NOT NULL,
    link       text,
    read_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

-- Catatan klik tombol WA. Label UI: "WA dibuka" (bukan "terkirim").
CREATE TABLE wa_logs (
    id           bigserial PRIMARY KEY,
    admin_id     uuid        NOT NULL REFERENCES admins(id),
    template_key text        NOT NULL,
    to_phone     text        NOT NULL,
    text         text        NOT NULL,
    entity       text        NOT NULL,
    entity_id    text        NOT NULL,
    opened_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_logs_entity_idx ON wa_logs (entity, entity_id);
