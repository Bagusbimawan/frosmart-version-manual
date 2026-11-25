CREATE TABLE carts (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid        NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cart_items (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id    uuid        NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    product_id uuid        NOT NULL REFERENCES products(id),
    qty        int         NOT NULL CHECK (qty > 0),
    note       text        NOT NULL DEFAULT '',
    added_at   timestamptz NOT NULL DEFAULT now(),
    UNIQUE (cart_id, product_id)
);
