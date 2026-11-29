-- Urutan item pesanan mengikuti urutan di keranjang.
ALTER TABLE order_items ADD COLUMN position int NOT NULL DEFAULT 0;
