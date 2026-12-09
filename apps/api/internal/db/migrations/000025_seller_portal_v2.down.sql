DROP TABLE IF EXISTS kitchen_invites;
ALTER TABLE kitchen_members DROP COLUMN IF EXISTS agreed_at, DROP COLUMN IF EXISTS last_login_ua, DROP COLUMN IF EXISTS linked_account;
UPDATE kitchen_members SET status = 'nonaktif' WHERE status = 'diundang';
ALTER TABLE kitchen_members DROP CONSTRAINT kitchen_members_status_check;
ALTER TABLE kitchen_members ADD CONSTRAINT kitchen_members_status_check CHECK (status IN ('aktif','nonaktif'));

ALTER TABLE complaints
    DROP COLUMN IF EXISTS kitchen_request, DROP COLUMN IF EXISTS kitchen_requested_at, DROP COLUMN IF EXISTS kitchen_requested_by,
    DROP COLUMN IF EXISTS kitchen_due_at, DROP COLUMN IF EXISTS kitchen_response, DROP COLUMN IF EXISTS kitchen_response_photo_ids,
    DROP COLUMN IF EXISTS kitchen_responded_at, DROP COLUMN IF EXISTS kitchen_responded_by;

DROP TABLE IF EXISTS payout_requests;
DROP SEQUENCE IF EXISTS payout_request_seq;
DROP TABLE IF EXISTS kitchen_notifications;
DROP TABLE IF EXISTS kitchen_activity;

ALTER TABLE shipments
    DROP COLUMN IF EXISTS production_status, DROP COLUMN IF EXISTS produce_by, DROP COLUMN IF EXISTS pack_checklist,
    DROP COLUMN IF EXISTS sealed_photo_upload_id, DROP COLUMN IF EXISTS pack_temp_c, DROP COLUMN IF EXISTS kitchen_issue,
    DROP COLUMN IF EXISTS kitchen_issue_at, DROP COLUMN IF EXISTS kitchen_issue_resolved_at, DROP COLUMN IF EXISTS kitchen_note;
ALTER TABLE order_items DROP COLUMN IF EXISTS preorder_days;
ALTER TABLE products
    DROP COLUMN IF EXISTS min_order, DROP COLUMN IF EXISTS preorder_enabled, DROP COLUMN IF EXISTS preorder_days,
    DROP COLUMN IF EXISTS preorder_weekly_quota, DROP COLUMN IF EXISTS preorder_max_per_order;
ALTER TABLE kitchens
    DROP CONSTRAINT IF EXISTS kitchens_closed_range,
    DROP COLUMN IF EXISTS accepting_orders, DROP COLUMN IF EXISTS closed_from, DROP COLUMN IF EXISTS closed_until,
    DROP COLUMN IF EXISTS closed_reason, DROP COLUMN IF EXISTS low_stock_threshold, DROP COLUMN IF EXISTS notify_prefs,
    DROP COLUMN IF EXISTS pending_story, DROP COLUMN IF EXISTS pending_cover_upload_id, DROP COLUMN IF EXISTS profile_submitted_at,
    DROP COLUMN IF EXISTS profile_reject_reason, DROP COLUMN IF EXISTS pirt_no, DROP COLUMN IF EXISTS halal_no;
