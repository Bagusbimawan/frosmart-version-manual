ALTER TABLE users ALTER COLUMN notif_prefs SET DEFAULT '{"in_app":true,"whatsapp":true,"email":false}';
DELETE FROM settings WHERE key = 'auto_notify';
DROP TRIGGER IF EXISTS notifications_queue_deliveries ON notifications;
DROP FUNCTION IF EXISTS queue_notification_deliveries();
DROP TABLE IF EXISTS notification_deliveries;
