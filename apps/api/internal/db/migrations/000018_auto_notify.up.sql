-- Notifikasi otomatis ke pembeli (email + WhatsApp). Setiap baris notifications (notifikasi in-app)
-- otomatis masuk antrean kirim per kanal. Worker mengirim, atau melewati kalau kanal dimatikan di pengaturan.
CREATE TABLE notification_deliveries (
    id              bigserial PRIMARY KEY,
    notification_id bigint      NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    channel         text        NOT NULL CHECK (channel IN ('email','wa')),
    status          text        NOT NULL DEFAULT 'antre' CHECK (status IN ('antre','terkirim','gagal','dilewati')),
    recipient       text,
    attempts        int         NOT NULL DEFAULT 0,
    next_at         timestamptz NOT NULL DEFAULT now(),
    error           text,
    sent_at         timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    UNIQUE (notification_id, channel)
);
CREATE INDEX notification_deliveries_due_idx ON notification_deliveries (next_at) WHERE status = 'antre';
CREATE INDEX notification_deliveries_recent_idx ON notification_deliveries (created_at DESC);
ALTER TABLE notification_deliveries ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION queue_notification_deliveries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind IN ('pesanan','pembayaran','pengiriman') THEN
    INSERT INTO notification_deliveries (notification_id, channel) VALUES (NEW.id, 'email'), (NEW.id, 'wa');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER notifications_queue_deliveries AFTER INSERT ON notifications
    FOR EACH ROW EXECUTE FUNCTION queue_notification_deliveries();

-- Saklar per kanal; mati sampai Pemilik menyalakannya di halaman Notifikasi otomatis.
INSERT INTO settings (key, value) VALUES ('auto_notify', '{"email":false,"wa":false}') ON CONFLICT (key) DO NOTHING;

-- Email status pesanan jadi aktif secara bawaan. Pembeli yang belum pernah mengubah preferensinya ikut diaktifkan.
ALTER TABLE users ALTER COLUMN notif_prefs SET DEFAULT '{"in_app":true,"whatsapp":true,"email":true}';
UPDATE users SET notif_prefs = '{"in_app":true,"whatsapp":true,"email":true}'
 WHERE notif_prefs = '{"in_app":true,"whatsapp":true,"email":false}'::jsonb;
