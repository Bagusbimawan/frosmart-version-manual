CREATE TABLE categories (
    id              bigserial PRIMARY KEY,
    name            text NOT NULL UNIQUE,
    slug            text NOT NULL UNIQUE,
    sort_order      int  NOT NULL DEFAULT 0,
    image_upload_id uuid REFERENCES uploads(id)
);

CREATE TABLE products (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kitchen_id        uuid        NOT NULL REFERENCES kitchens(id),
    category_id       bigint      NOT NULL REFERENCES categories(id),
    name              text        NOT NULL,
    slug              text        NOT NULL UNIQUE,
    description       text        NOT NULL DEFAULT '',
    ingredients       text        NOT NULL DEFAULT '',
    cooking_guide     text        NOT NULL DEFAULT '',
    price             bigint      NOT NULL CHECK (price > 0),
    stock             int         NOT NULL DEFAULT 0 CHECK (stock >= 0),
    max_per_order     int         NOT NULL DEFAULT 10 CHECK (max_per_order > 0),
    net_weight        text        NOT NULL DEFAULT '',
    contents          text        NOT NULL DEFAULT '',
    ship_weight_grams int         NOT NULL CHECK (ship_weight_grams > 0),
    storage_temp      text        NOT NULL DEFAULT '−18 °C',
    shelf_life        text        NOT NULL DEFAULT '',
    storage_guide     text        NOT NULL DEFAULT '',
    -- Nomor PIRT/halal tidak di-hardcode: NULL = belum diisi admin (UI: PlaceholderChip [NO. HALAL]).
    halal_certified   boolean     NOT NULL DEFAULT false,
    pirt_no           text,
    halal_no          text,
    is_new            boolean     NOT NULL DEFAULT false,
    status            text        NOT NULL DEFAULT 'draf' CHECK (status IN ('draf','tayang','arsip')),
    rating_avg        numeric(2,1) NOT NULL DEFAULT 0,
    rating_count      int         NOT NULL DEFAULT 0,
    sold_count        int         NOT NULL DEFAULT 0,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    version           int         NOT NULL DEFAULT 1
);
CREATE INDEX products_kitchen_idx ON products (kitchen_id);
CREATE INDEX products_category_idx ON products (category_id);
CREATE INDEX products_search_idx ON products USING gin (to_tsvector('simple', name || ' ' || description));

CREATE TABLE product_images (
    id         bigserial PRIMARY KEY,
    product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    upload_id  uuid NOT NULL REFERENCES uploads(id),
    sort_order int  NOT NULL DEFAULT 0
);

CREATE TABLE product_requests (
    id         bigserial PRIMARY KEY,
    keyword    text        NOT NULL,
    user_id    uuid        REFERENCES users(id),
    city_name  text        NOT NULL DEFAULT '',
    status     text        NOT NULL DEFAULT 'baru' CHECK (status IN ('baru','ditinjau','ditambahkan','ditolak')),
    created_at timestamptz NOT NULL DEFAULT now()
);
