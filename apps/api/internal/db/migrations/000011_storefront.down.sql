DROP INDEX IF EXISTS products_name_trgm_idx;
DROP TABLE IF EXISTS search_log;
ALTER TABLE cities DROP COLUMN IF EXISTS in_service_area;
ALTER TABLE users DROP COLUMN IF EXISTS deleted_at;
ALTER TABLE users DROP COLUMN IF EXISTS password_changed_at;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_status_check;
ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('aktif','diblokir'));
ALTER TABLE kitchens DROP COLUMN IF EXISTS short_story;
ALTER TABLE kitchens DROP COLUMN IF EXISTS area;
