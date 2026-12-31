-- 0006_notifications.up.sql
-- Human-sovereign, HC-META-encrypted notifications ledger with internal dedupe_key.

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('share', 'security', 'system')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  dedupe_key TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_owner_read_created
  ON notifications(owner_uuid, read_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_owner_created
  ON notifications(owner_uuid, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_owner_dedupe
  ON notifications(owner_uuid, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
