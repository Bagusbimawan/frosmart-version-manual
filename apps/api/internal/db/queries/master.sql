/* ---------- Produk ---------- */

-- name: AdminListProducts :many
SELECT p.id, p.name, p.slug, p.status, p.price, p.distributor_price, p.stock, p.net_weight, p.contents, p.version,
       c.name AS category_name, k.name AS kitchen_name, k.id AS kitchen_id,
       coalesce((SELECT u.bucket || '|' || u.object_key FROM product_images pi JOIN uploads u ON u.id = pi.upload_id
                 WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1), '')::text AS image
FROM products p JOIN categories c ON c.id = p.category_id JOIN kitchens k ON k.id = p.kitchen_id
WHERE (p.status <> 'arsip' OR sqlc.arg(with_archive)::bool)
  AND (sqlc.arg(q)::text = '' OR p.name ILIKE '%' || sqlc.arg(q) || '%')
  AND (sqlc.narg(kitchen_id)::uuid IS NULL OR p.kitchen_id = sqlc.narg(kitchen_id))
ORDER BY k.name, p.name;

-- name: AdminGetProduct :one
SELECT * FROM products WHERE id = $1;

-- name: AdminProductImages :many
SELECT pi.upload_id, (u.bucket || '|' || u.object_key)::text AS image
FROM product_images pi JOIN uploads u ON u.id = pi.upload_id WHERE pi.product_id = $1 ORDER BY pi.sort_order;

-- name: SlugTaken :one
SELECT EXISTS (SELECT 1 FROM products WHERE slug = $1 AND id <> $2)::bool;

-- name: CreateProduct :one
INSERT INTO products (kitchen_id, category_id, name, slug, description, ingredients, cooking_guide, storage_guide, price, distributor_price, stock, max_per_order,
                      net_weight, contents, ship_weight_grams, storage_temp, shelf_life, box_size, halal_certified, pirt_no, halal_no, status, is_new,
                      min_order, preorder_enabled, preorder_days, preorder_weekly_quota, preorder_max_per_order)
VALUES (@kitchen_id, @category_id, @name, @slug, @description, @ingredients, @cooking_guide, @storage_guide, @price, @distributor_price, @stock, @max_per_order,
        @net_weight, @contents, @ship_weight_grams, @storage_temp, @shelf_life, @box_size, @halal_certified, @pirt_no, @halal_no, @status, true,
        @min_order, @preorder_enabled, @preorder_days, sqlc.narg(preorder_weekly_quota), @preorder_max_per_order)
RETURNING id, version;

-- name: UpdateProduct :one
UPDATE products SET kitchen_id = @kitchen_id, category_id = @category_id, name = @name, slug = @slug, description = @description,
       ingredients = @ingredients, cooking_guide = @cooking_guide, storage_guide = @storage_guide, price = @price,
       distributor_price = @distributor_price, stock = @stock,
       max_per_order = @max_per_order, net_weight = @net_weight, contents = @contents, ship_weight_grams = @ship_weight_grams,
       storage_temp = @storage_temp, shelf_life = @shelf_life, box_size = @box_size, halal_certified = @halal_certified,
       pirt_no = @pirt_no, halal_no = @halal_no, status = @status, min_order = @min_order, preorder_enabled = @preorder_enabled,
       preorder_days = @preorder_days, preorder_weekly_quota = sqlc.narg(preorder_weekly_quota), preorder_max_per_order = @preorder_max_per_order,
       updated_at = now(), version = version + 1
WHERE id = @id AND version = @version
RETURNING version;

-- name: SetProductStatus :one
UPDATE products SET status = $2, updated_at = now(), version = version + 1 WHERE id = $1 RETURNING version;

-- name: DeleteProductImages :exec
DELETE FROM product_images WHERE product_id = $1;

-- name: AddProductImage :exec
INSERT INTO product_images (product_id, upload_id, sort_order) VALUES ($1, $2, $3);

-- name: ListCategoriesAdmin :many
SELECT id, name FROM categories ORDER BY sort_order, name;

-- name: ListKitchenOptions :many
SELECT k.id, k.name, ci.name AS city FROM kitchens k JOIN cities ci ON ci.id = k.city_id WHERE k.status <> 'nonaktif' ORDER BY k.name;

/* ---------- Dapur ---------- */

-- name: AdminListKitchens :many
SELECT k.id, k.name, k.slug, k.status, k.pic_name, k.pic_phone, ci.name AS city,
       (SELECT count(*) FROM products p WHERE p.kitchen_id = k.id AND p.status <> 'arsip')::int AS products
FROM kitchens k JOIN cities ci ON ci.id = k.city_id ORDER BY k.status = 'nonaktif', k.name;

-- name: AdminGetKitchen :one
SELECT k.*, ci.name AS city FROM kitchens k JOIN cities ci ON ci.id = k.city_id WHERE k.id = $1;

-- name: CreateKitchen :one
INSERT INTO kitchens (name, slug, pic_name, pic_phone, city_id, pickup_address, status, area, short_story, story)
VALUES (@name, @slug, @pic_name, @pic_phone, @city_id, @pickup_address, 'uji_kirim', @area, '', '')
RETURNING id;

-- name: KitchenSlugTaken :one
SELECT EXISTS (SELECT 1 FROM kitchens WHERE slug = $1)::bool;

-- name: UpdateKitchen :exec
UPDATE kitchens SET pic_name = @pic_name, pic_phone = @pic_phone, pickup_address = @pickup_address, status = @status,
       payout_bank = @payout_bank, payout_account_no = @payout_account_no, payout_account_name = @payout_account_name,
       revenue_share_note = @revenue_share_note, pirt_no = sqlc.narg(pirt_no), halal_no = sqlc.narg(halal_no), updated_at = now()
WHERE id = @id;

-- name: DeletePickupSchedule :exec
DELETE FROM pickup_schedules WHERE kitchen_id = $1 AND weekday = $2;

-- name: UpsertPickupSchedule :exec
INSERT INTO pickup_schedules (kitchen_id, weekday, pickup_at) VALUES ($1, $2, $3::time)
ON CONFLICT (kitchen_id, weekday) DO UPDATE SET pickup_at = EXCLUDED.pickup_at;

-- name: ListAllPickupSchedules :many
SELECT ps.kitchen_id, ps.weekday, ps.pickup_at::text AS pickup_at FROM pickup_schedules ps ORDER BY ps.kitchen_id, ps.weekday;

/* ---------- Pengajuan dapur ---------- */

-- name: ListApplications :many
SELECT * FROM kitchen_applications WHERE stage NOT IN ('aktif','ditolak') ORDER BY submitted_at DESC;

-- name: GetApplication :one
SELECT * FROM kitchen_applications WHERE id = $1;

-- name: UpdateApplication :exec
UPDATE kitchen_applications SET stage = @stage, checklist = @checklist, notes = @notes, stage_log = @stage_log,
       rejected_reason = @rejected_reason, kitchen_id = @kitchen_id, updated_at = now()
WHERE id = @id;

-- name: CreateApplication :one
INSERT INTO kitchen_applications (kitchen_name, owner_name, phone, area, city_name, address, categories, capacity, freezer, pirt_status, halal_status, sells_on, product_count, message, photo_upload_ids)
VALUES (@kitchen_name, @owner_name, @phone, @area, @city_name, @address, @categories, @capacity, @freezer, @pirt_status, @halal_status, @sells_on, @product_count, @message, @photo_upload_ids)
RETURNING id;

/* ---------- Rekening & pengaturan ---------- */

-- name: ListBanksAll :many
SELECT * FROM bank_accounts ORDER BY sort_order, id;

-- name: CreateBank :one
INSERT INTO bank_accounts (bank, account_no, account_name, sort_order, active) VALUES ($1, $2, $3, $4, $5) RETURNING id;

-- name: UpdateBank :execrows
UPDATE bank_accounts SET bank = $2, account_no = $3, account_name = $4, sort_order = $5, active = $6, updated_at = now() WHERE id = $1;

/* ---------- Ongkir, area, jadwal ---------- */

-- name: ListCitiesAdmin :many
SELECT * FROM cities ORDER BY in_service_area DESC, name;

-- name: CreateCity :one
-- Kota yang sudah ada (daftar kab/kota se-Indonesia) tetapi di luar area layanan dimasukkan ke area layanan.
INSERT INTO cities (name, slug, active, in_service_area) VALUES ($1, $2, true, true)
ON CONFLICT (name) DO UPDATE SET in_service_area = true, active = true, inactive_reason = NULL
WHERE cities.in_service_area = false
RETURNING id;

-- name: UpdateCity :execrows
UPDATE cities SET active = $2, inactive_reason = $3 WHERE id = $1;

-- name: ListRatesAll :many
SELECT origin_city_id, dest_city_id, price, courier_cost_min, courier_cost_max, duration_minutes FROM shipping_rates;

-- name: UpsertRate :exec
INSERT INTO shipping_rates (origin_city_id, dest_city_id, price, courier_cost_min, courier_cost_max, duration_minutes)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (origin_city_id, dest_city_id) DO UPDATE SET price = EXCLUDED.price, courier_cost_min = EXCLUDED.courier_cost_min,
  courier_cost_max = EXCLUDED.courier_cost_max, duration_minutes = EXCLUDED.duration_minutes, updated_at = now();

-- name: ListHolidaysAdmin :many
SELECT h.id, h.day, coalesce(h.end_day, h.day)::date AS end_day, h.note, h.kitchen_id, coalesce(k.name, '')::text AS kitchen_name
FROM holidays h LEFT JOIN kitchens k ON k.id = h.kitchen_id
WHERE coalesce(h.end_day, h.day) >= $1 ORDER BY h.day LIMIT 50;

-- name: CreateHoliday :one
INSERT INTO holidays (day, end_day, note, kitchen_id) VALUES ($1, $2, $3, $4) RETURNING id;

-- name: DeleteHoliday :execrows
DELETE FROM holidays WHERE id = $1;

/* ---------- Permintaan produk ---------- */

-- name: ListProductRequestsGrouped :many
SELECT lower(trim(regexp_replace(keyword, '^Stok habis: ', '')))::text AS keyword,
       count(*)::int AS requesters,
       coalesce(string_agg(DISTINCT nullif(city_name, ''), ', '), '')::text AS cities,
       max(created_at)::timestamptz AS last_at,
       (array_agg(status ORDER BY CASE status WHEN 'tersedia' THEN 3 WHEN 'diteruskan' THEN 2 ELSE 1 END DESC))[1]::text AS status,
       max(forwarded_kitchens)::int AS forwarded,
       bool_or(keyword LIKE 'Stok habis: %')::bool AS restock
FROM product_requests WHERE status <> 'ditolak'
GROUP BY 1 ORDER BY count(*) DESC, max(created_at) DESC LIMIT 100;

-- name: SetRequestStatus :exec
UPDATE product_requests SET status = $2, forwarded_kitchens = greatest(forwarded_kitchens, $3)
WHERE lower(trim(regexp_replace(keyword, '^Stok habis: ', ''))) = $1 AND status <> 'ditolak';

-- name: RequestersForKeyword :many
SELECT DISTINCT u.id, u.name, u.phone FROM product_requests r JOIN users u ON u.id = r.user_id
WHERE lower(trim(regexp_replace(r.keyword, '^Stok habis: ', ''))) = $1 AND u.status = 'aktif';

-- name: AdminListCategoriesFull :many
SELECT c.id, c.name, c.slug, c.sort_order, c.image_upload_id,
       coalesce(u.bucket || '|' || u.object_key, '')::text AS image,
       (SELECT count(*) FROM products p WHERE p.category_id = c.id)::int AS product_count,
       (SELECT count(*) FROM products p WHERE p.category_id = c.id AND p.status = 'tayang')::int AS live_count
FROM categories c LEFT JOIN uploads u ON u.id = c.image_upload_id
ORDER BY c.sort_order, c.name;

-- name: CategoryNameTaken :one
SELECT EXISTS (SELECT 1 FROM categories WHERE (lower(name) = lower(@name) OR slug = @slug) AND id <> @id)::bool;

-- name: CreateCategory :one
INSERT INTO categories (name, slug, sort_order, image_upload_id)
VALUES (@name, @slug, (SELECT coalesce(max(sort_order), 0) + 1 FROM categories), @image_upload_id)
RETURNING id;

-- name: UpdateCategory :execrows
UPDATE categories SET name = @name, slug = @slug, image_upload_id = @image_upload_id WHERE id = @id;

-- name: SetCategoryOrder :exec
UPDATE categories SET sort_order = @sort_order WHERE id = @id;

-- name: CategoryProductCount :one
SELECT count(*)::int FROM products WHERE category_id = $1;

-- name: DeleteCategory :execrows
DELETE FROM categories WHERE id = $1;

-- name: SetKitchenCover :execrows
UPDATE kitchens SET cover_upload_id = @cover_upload_id, updated_at = now() WHERE id = @id;
