-- 0005_drop_lobster_keys.down.sql
-- Restore lobster_keys table and api_tokens actor_type/lobster_key_id columns if rolling back.

CREATE TABLE IF NOT EXISTS lobster_keys (
  id TEXT PRIMARY KEY,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  key_fingerprint TEXT NOT NULL,
  can_read INTEGER NOT NULL DEFAULT 1,
  can_write INTEGER NOT NULL DEFAULT 0,
  can_edit INTEGER NOT NULL DEFAULT 0,
  can_delete INTEGER NOT NULL DEFAULT 0,
  rate_limit_per_min INTEGER NOT NULL DEFAULT 120,
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lobster_keys_owner ON lobster_keys(owner_uuid);

CREATE TABLE api_tokens_v1 (
  token_hash TEXT PRIMARY KEY,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('human', 'agent')),
  lobster_key_id TEXT REFERENCES lobster_keys(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

INSERT INTO api_tokens_v1 (token_hash, owner_uuid, actor_type, lobster_key_id, created_at, expires_at)
SELECT token_hash, owner_uuid, 'human', NULL, created_at, expires_at
FROM api_tokens;

DROP TABLE api_tokens;
ALTER TABLE api_tokens_v1 RENAME TO api_tokens;

CREATE INDEX IF NOT EXISTS idx_api_tokens_owner ON api_tokens(owner_uuid);
CREATE INDEX IF NOT EXISTS idx_api_tokens_expires ON api_tokens(expires_at);
