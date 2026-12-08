DELETE FROM cities c WHERE c.id > 1000 AND c.province <> ''
  AND NOT EXISTS (SELECT 1 FROM addresses a WHERE a.city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM kitchens k WHERE k.city_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM shipping_rates r WHERE r.origin_city_id = c.id OR r.dest_city_id = c.id);
ALTER TABLE cities DROP COLUMN IF EXISTS province;
