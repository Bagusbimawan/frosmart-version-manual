-- Idempotency-Key checkout: request ulang (klik ganda, jaringan mengulang) mengembalikan pesanan yang sama.
CREATE TABLE order_requests (
    user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key        text        NOT NULL CHECK (length(key) BETWEEN 8 AND 64),
    order_id   uuid        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);
CREATE INDEX order_requests_created_idx ON order_requests (created_at);
ALTER TABLE order_requests ENABLE ROW LEVEL SECURITY;
