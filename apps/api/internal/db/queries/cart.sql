-- name: EnsureCart :one
INSERT INTO carts (user_id) VALUES ($1)
ON CONFLICT (user_id) DO UPDATE SET updated_at = now()
RETURNING id;

-- name: ListCartItems :many
SELECT ci.product_id, ci.qty, ci.selected
FROM cart_items ci JOIN carts c ON c.id = ci.cart_id
WHERE c.user_id = $1
ORDER BY ci.added_at, ci.product_id;

-- name: ClearCart :exec
DELETE FROM cart_items WHERE cart_id = $1;

-- name: UpsertCartItem :exec
INSERT INTO cart_items (cart_id, product_id, qty, selected) VALUES ($1, $2, $3, $4)
ON CONFLICT (cart_id, product_id) DO UPDATE SET qty = EXCLUDED.qty, selected = EXCLUDED.selected;

-- name: DeleteCartProducts :exec
DELETE FROM cart_items WHERE cart_id = $1 AND product_id = ANY(sqlc.arg(product_ids)::uuid[]);

-- name: ResolveProducts :many
-- Data terkini untuk barang di keranjang (harga, stok, status dapur, foto pertama).
SELECT p.id, p.slug, p.name, p.price, p.stock, p.max_per_order, p.net_weight, p.contents, p.storage_temp,
       p.ship_weight_grams, p.status, p.min_order, p.preorder_enabled, p.preorder_days, p.preorder_weekly_quota, p.preorder_max_per_order,
       -- Pre-order yang sudah dipesan minggu ini (Senin–Minggu WIB), kecuali pesanan batal/kedaluwarsa.
       (SELECT coalesce(sum(oi.qty), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = p.id AND oi.preorder_days IS NOT NULL AND o.payment_status NOT IN ('kadaluarsa','dibatalkan')
           AND o.created_at >= (date_trunc('week', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'))::int AS preorder_used_week,
       k.id AS kitchen_id, k.name AS kitchen_name, k.slug AS kitchen_slug, k.status AS kitchen_status,
       k.accepting_orders AS kitchen_accepting,
       (k.closed_from IS NOT NULL AND (now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN k.closed_from AND coalesce(k.closed_until, k.closed_from))::bool AS kitchen_closed,
       k.closed_until AS kitchen_closed_until,
       k.city_id AS kitchen_city_id, ci.name AS kitchen_city,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM products p
JOIN kitchens k ON k.id = p.kitchen_id
JOIN cities ci ON ci.id = k.city_id
WHERE p.id = ANY(sqlc.arg(ids)::uuid[]);

-- name: LockProducts :many
-- Kunci baris stok saat membuat pesanan (urut id supaya tidak deadlock).
SELECT p.id, p.stock
FROM products p
WHERE p.id = ANY(sqlc.arg(ids)::uuid[])
ORDER BY p.id
FOR UPDATE;
