-- Catatan internal admin per pesanan (penulis + waktu), tidak terlihat pembeli.
CREATE TABLE order_notes (
    id         bigserial PRIMARY KEY,
    order_id   uuid        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    admin_id   uuid        NOT NULL REFERENCES admins(id),
    body       text        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_notes_order_idx ON order_notes (order_id, created_at DESC);
ALTER TABLE order_notes ENABLE ROW LEVEL SECURITY;

-- Jenis pengiriman & catatan internal per kiriman.
ALTER TABLE shipments ADD COLUMN method text NOT NULL DEFAULT 'mitra_logistik' CHECK (method IN ('mitra_logistik','antar_dapur'));
ALTER TABLE shipments ADD COLUMN internal_note text NOT NULL DEFAULT '';
ALTER TABLE shipments ADD COLUMN eta_end timestamptz;
ALTER TABLE shipments ADD COLUMN packed_at timestamptz;

-- Satu foto per jenis per kiriman (diganti kalau diunggah ulang).
CREATE UNIQUE INDEX shipment_photos_kind_uniq ON shipment_photos (shipment_id, kind);
