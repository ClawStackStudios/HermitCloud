-- 0003_superlobster_and_invites.up.sql
-- System-wide SuperLobster settings, single-use invite tokens, and uptime buckets.

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO system_settings (key, value) VALUES
  ('allow_signups', 'true'),
  ('default_user_quota_gb', '50'),
  ('audit_retention_days', '30'),
  ('uptime_retention_days', '90'),
  ('backup_enabled', 'false'),
  ('backup_interval_minutes', '1440'),
  ('backup_retention_count', '7');

CREATE TABLE IF NOT EXISTS invite_tokens (
  token_hash TEXT PRIMARY KEY,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_invite_tokens_expires ON invite_tokens(expires_at);

CREATE TABLE IF NOT EXISTS uptime_buckets (
  bucket_ms INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'up',
  recorded_at TEXT NOT NULL
);
