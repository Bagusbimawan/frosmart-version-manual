DELETE FROM uploads WHERE owner_type = 'kitchen';
ALTER TABLE uploads DROP CONSTRAINT uploads_owner_type_check;
ALTER TABLE uploads ADD CONSTRAINT uploads_owner_type_check CHECK (owner_type IN ('user','admin','system'));
ALTER TABLE shipments DROP COLUMN kitchen_ready_at;
DROP TABLE product_submissions;
DROP TABLE kitchen_members;
