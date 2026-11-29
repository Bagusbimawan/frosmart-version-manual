DROP INDEX shipment_photos_kind_uniq;
ALTER TABLE shipments DROP COLUMN packed_at;
ALTER TABLE shipments DROP COLUMN eta_end;
ALTER TABLE shipments DROP COLUMN internal_note;
ALTER TABLE shipments DROP COLUMN method;
DROP TABLE order_notes;
