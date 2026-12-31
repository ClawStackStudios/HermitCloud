-- 0006_notifications.down.sql
-- Drop notifications table and indexes.

DROP INDEX IF EXISTS idx_notifications_owner_dedupe;
DROP INDEX IF EXISTS idx_notifications_owner_created;
DROP INDEX IF EXISTS idx_notifications_owner_read_created;
DROP TABLE IF EXISTS notifications;
