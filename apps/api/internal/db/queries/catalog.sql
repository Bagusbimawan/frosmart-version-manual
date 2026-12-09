-- Katalog publik (toko pembeli). Pencarian: setiap kata harus muncul di nama/kategori/deskripsi/dapur.

-- name: ListProducts :many
SELECT p.id, p.slug, p.name, p.price, p.stock, p.max_per_order, p.net_weight, p.contents, p.storage_temp,
       p.halal_certified, p.is_new, p.rating_avg, p.rating_count, p.sold_count,
       k.name AS kitchen_name, k.slug AS kitchen_slug, k.status AS kitchen_status,
       p.preorder_enabled, p.preorder_days,
       (NOT k.accepting_orders OR (k.closed_from IS NOT NULL AND (now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN k.closed_from AND coalesce(k.closed_until, k.closed_from)))::bool AS kitchen_off,
       c.slug AS category_slug, c.name AS category_name,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1), '')::text AS image,
       count(*) OVER () AS total
FROM products p
JOIN kitchens k ON k.id = p.kitchen_id
JOIN categories c ON c.id = p.category_id
WHERE p.status = 'tayang' AND k.status <> 'nonaktif'
  AND (cardinality(@categories::text[]) = 0 OR c.slug = ANY(@categories::text[]))
  AND (cardinality(@kitchens::text[]) = 0 OR k.slug = ANY(@kitchens::text[]))
  AND NOT EXISTS (
        SELECT 1 FROM unnest(@words::text[]) w
        WHERE lower(p.name || ' ' || c.name || ' ' || p.description || ' ' || k.name) NOT LIKE '%' || w || '%')
  AND (NOT @halal_only::bool OR p.halal_certified)
  AND (NOT @in_stock_only::bool OR p.stock > 0)
  AND (@pickup_weekday::int = 0 OR EXISTS (
        SELECT 1 FROM pickup_schedules s WHERE s.kitchen_id = k.id AND s.weekday = @pickup_weekday::int))
  AND (@price_min::bigint = 0 OR p.price >= @price_min::bigint)
  AND (@price_max::bigint = 0 OR p.price <= @price_max::bigint)
  AND (sqlc.narg(exclude_id)::uuid IS NULL OR p.id <> sqlc.narg(exclude_id)::uuid)
ORDER BY
  CASE WHEN @sort::text = 'termurah' THEN p.price END ASC,
  CASE WHEN @sort::text = 'termahal' THEN p.price END DESC,
  CASE WHEN @sort::text = 'terlaris' THEN p.sold_count END DESC,
  CASE WHEN @sort::text = 'rating' THEN p.rating_avg END DESC,
  CASE WHEN @sort::text = 'terbaru' THEN p.created_at END DESC,
  -- Paling relevan: kata cocok di nama dulu, stok ada dulu, lalu terlaris.
  (cardinality(@words::text[]) > 0 AND lower(p.name) LIKE '%' || coalesce((@words::text[])[1], '') || '%') DESC,
  (p.stock > 0 OR p.preorder_enabled) DESC, p.sold_count DESC, p.name
LIMIT @lim::int OFFSET @off::int;

-- name: ProductFacets :many
-- Hitungan filter (kategori, dapur, halal, stok, jemput hari ini) untuk kata kunci yang sama.
SELECT 'category'::text AS kind, c.slug AS key, c.name AS label, count(*)::int AS n
FROM products p JOIN kitchens k ON k.id = p.kitchen_id JOIN categories c ON c.id = p.category_id
WHERE p.status = 'tayang' AND k.status <> 'nonaktif'
  AND NOT EXISTS (SELECT 1 FROM unnest(@words::text[]) w
                  WHERE lower(p.name || ' ' || c.name || ' ' || p.description || ' ' || k.name) NOT LIKE '%' || w || '%')
  AND (cardinality(@kitchens::text[]) = 0 OR k.slug = ANY(@kitchens::text[]))
GROUP BY c.slug, c.name, c.sort_order
UNION ALL
SELECT 'kitchen', k.slug, k.name, count(*)::int
FROM products p JOIN kitchens k ON k.id = p.kitchen_id JOIN categories c ON c.id = p.category_id
WHERE p.status = 'tayang' AND k.status <> 'nonaktif'
  AND NOT EXISTS (SELECT 1 FROM unnest(@words::text[]) w
                  WHERE lower(p.name || ' ' || c.name || ' ' || p.description || ' ' || k.name) NOT LIKE '%' || w || '%')
  AND (cardinality(@kitchens::text[]) = 0 OR k.slug = ANY(@kitchens::text[]))
GROUP BY k.slug, k.name
UNION ALL
SELECT 'flag', f.key, f.key, count(*) FILTER (WHERE f.ok)::int
FROM products p JOIN kitchens k ON k.id = p.kitchen_id JOIN categories c ON c.id = p.category_id
CROSS JOIN LATERAL (VALUES
    ('halal', p.halal_certified),
    ('in_stock', p.stock > 0),
    ('pickup_today', EXISTS (SELECT 1 FROM pickup_schedules s WHERE s.kitchen_id = k.id AND s.weekday = @pickup_weekday::int))
  ) AS f(key, ok)
WHERE p.status = 'tayang' AND k.status <> 'nonaktif'
  AND NOT EXISTS (SELECT 1 FROM unnest(@words::text[]) w
                  WHERE lower(p.name || ' ' || c.name || ' ' || p.description || ' ' || k.name) NOT LIKE '%' || w || '%')
  AND (cardinality(@kitchens::text[]) = 0 OR k.slug = ANY(@kitchens::text[]))
GROUP BY f.key;

-- name: CountProductsForWords :one
SELECT count(*)::int
FROM products p JOIN kitchens k ON k.id = p.kitchen_id JOIN categories c ON c.id = p.category_id
WHERE p.status = 'tayang' AND k.status <> 'nonaktif'
  AND NOT EXISTS (SELECT 1 FROM unnest(@words::text[]) w
                  WHERE lower(p.name || ' ' || c.name || ' ' || p.description || ' ' || k.name) NOT LIKE '%' || w || '%');

-- name: ListCategoriesWithCount :many
SELECT c.id, c.slug, c.name, c.sort_order,
       coalesce(u.bucket || '|' || u.object_key, '')::text AS image,
       (SELECT count(*) FROM products p JOIN kitchens k ON k.id = p.kitchen_id
        WHERE p.category_id = c.id AND p.status = 'tayang' AND k.status <> 'nonaktif')::int AS product_count
FROM categories c LEFT JOIN uploads u ON u.id = c.image_upload_id
ORDER BY c.sort_order, c.name;

-- name: GetProductBySlug :one
SELECT p.*, k.name AS kitchen_name, k.slug AS kitchen_slug, k.status AS kitchen_status, k.area AS kitchen_area,
       k.accepting_orders AS kitchen_accepting, k.closed_until AS kitchen_closed_until,
       (k.closed_from IS NOT NULL AND (now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN k.closed_from AND coalesce(k.closed_until, k.closed_from))::bool AS kitchen_closed,
       k.since AS kitchen_since, k.city_id AS kitchen_city_id, ci.name AS kitchen_city,
       coalesce(ku.bucket || '|' || ku.object_key, '')::text AS kitchen_image,
       c.slug AS category_slug, c.name AS category_name
FROM products p
JOIN kitchens k ON k.id = p.kitchen_id
JOIN cities ci ON ci.id = k.city_id
JOIN categories c ON c.id = p.category_id
LEFT JOIN uploads ku ON ku.id = k.cover_upload_id
WHERE p.slug = $1 AND p.status = 'tayang' AND k.status <> 'nonaktif';

-- name: ListProductImages :many
SELECT (u.bucket || '|' || u.object_key)::text AS image
FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
WHERE pi.product_id = $1 ORDER BY pi.sort_order;

-- name: ListPickupSchedules :many
SELECT weekday, pickup_at FROM pickup_schedules WHERE kitchen_id = $1 ORDER BY weekday;

-- name: ListRatesFromCity :many
-- Tarif dari kota dapur ke semua kota tujuan yang aktif (estimasi di halaman produk).
SELECT r.dest_city_id, c.name AS dest_city, r.price, r.duration_minutes
FROM shipping_rates r JOIN cities c ON c.id = r.dest_city_id
WHERE r.origin_city_id = $1 AND c.active AND c.in_service_area
ORDER BY c.name;

-- name: ListPublishedReviews :many
-- Ulasan tayang + suhu saat tiba dari log kiriman.
SELECT r.id, r.rating, r.tags, r.body, r.created_at, r.admin_reply, u.name AS user_name,
       p.name AS product_name, p.slug AS product_slug,
       coalesce(tl.temp_c, 0)::float8 AS arrival_temp, (tl.temp_c IS NOT NULL)::bool AS has_arrival_temp,
       count(*) OVER () AS total
FROM reviews r
JOIN users u ON u.id = r.user_id
JOIN products p ON p.id = r.product_id
JOIN order_items oi ON oi.id = r.order_item_id
LEFT JOIN LATERAL (SELECT t.temp_c FROM shipment_temp_logs t WHERE t.shipment_id = oi.shipment_id AND t.stage = 'tiba'
                   ORDER BY t.at DESC LIMIT 1) tl ON true
WHERE r.status = 'tayang'
  AND (sqlc.narg(product_id)::uuid IS NULL OR r.product_id = sqlc.narg(product_id)::uuid)
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR p.kitchen_id = sqlc.narg(kitchen_id)::uuid)
ORDER BY r.created_at DESC
LIMIT @lim::int OFFSET @off::int;

-- name: ReviewFrozenStats :one
-- Persentase ulasan yang tiba masih beku (suhu tiba ≤ −15 °C).
SELECT count(*)::int AS with_temp,
       count(*) FILTER (WHERE t.temp_c <= -15)::int AS frozen
FROM reviews r
JOIN products p ON p.id = r.product_id
JOIN order_items oi ON oi.id = r.order_item_id
JOIN LATERAL (SELECT temp_c FROM shipment_temp_logs WHERE shipment_id = oi.shipment_id AND stage = 'tiba'
              ORDER BY at DESC LIMIT 1) t ON true
WHERE r.status = 'tayang'
  AND (sqlc.narg(product_id)::uuid IS NULL OR r.product_id = sqlc.narg(product_id)::uuid)
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR p.kitchen_id = sqlc.narg(kitchen_id)::uuid);

-- name: ListKitchensPublic :many
SELECT k.id, k.slug, k.name, k.status, k.area, ci.name AS city,
       coalesce(u.bucket || '|' || u.object_key, '')::text AS image,
       (SELECT count(*) FROM products p WHERE p.kitchen_id = k.id AND p.status = 'tayang')::int AS product_count
FROM kitchens k JOIN cities ci ON ci.id = k.city_id LEFT JOIN uploads u ON u.id = k.cover_upload_id
WHERE k.status <> 'nonaktif'
ORDER BY (k.status = 'aktif') DESC, k.name;

-- name: GetKitchenBySlug :one
SELECT k.id, k.slug, k.name, k.status, k.area, k.story, k.short_story, k.certificates, k.since, k.pic_name,
       k.accepting_orders, k.closed_until,
       (k.closed_from IS NOT NULL AND (now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN k.closed_from AND coalesce(k.closed_until, k.closed_from))::bool AS closed_now,
       ci.name AS city, coalesce(u.bucket || '|' || u.object_key, '')::text AS image,
       (SELECT count(*) FROM products p WHERE p.kitchen_id = k.id AND p.status = 'tayang')::int AS product_count,
       (SELECT coalesce(sum(p.rating_count), 0) FROM products p WHERE p.kitchen_id = k.id AND p.status = 'tayang')::int AS review_count,
       (SELECT coalesce(round(sum(p.rating_avg * p.rating_count) / nullif(sum(p.rating_count), 0), 1), 0)
          FROM products p WHERE p.kitchen_id = k.id AND p.status = 'tayang')::numeric AS rating_avg,
       (SELECT count(DISTINCT s.order_id) FROM shipments s WHERE s.kitchen_id = k.id AND s.status = 'selesai')::int AS completed_orders,
       EXISTS (SELECT 1 FROM products p WHERE p.kitchen_id = k.id AND p.halal_certified AND p.status = 'tayang') AS has_halal
FROM kitchens k JOIN cities ci ON ci.id = k.city_id LEFT JOIN uploads u ON u.id = k.cover_upload_id
WHERE k.slug = $1 AND k.status <> 'nonaktif';

-- name: ListCities :many
SELECT id, name, slug, province, active, in_service_area, inactive_reason FROM cities ORDER BY in_service_area DESC, province, name;

-- name: GetCity :one
SELECT id, name, slug, active, in_service_area, inactive_reason FROM cities WHERE id = $1;

-- name: LogSearch :exec
INSERT INTO search_log (query, user_id, result_count) VALUES ($1, $2, $3);

-- name: SearchSuggestions :many
SELECT lower(query)::text AS q, count(*)::int AS n
FROM search_log
WHERE lower(query) LIKE @prefix::text || '%' AND at > now() - interval '30 days'
GROUP BY lower(query) ORDER BY n DESC, q LIMIT 5;

-- name: PopularSearches :many
SELECT lower(query)::text AS q, count(*)::int AS n
FROM search_log WHERE at > now() - interval '7 days'
GROUP BY lower(query) ORDER BY n DESC, q LIMIT @lim::int;

-- name: CreateProductRequest :one
INSERT INTO product_requests (keyword, user_id, city_name) VALUES ($1, $2, $3) RETURNING id;
