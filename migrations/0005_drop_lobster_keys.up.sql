-- 0005_drop_lobster_keys.up.sql
-- Decommission lb- LobsterKeys and agent bearer sessions under PRAGMA foreign_keys = ON.

-- 1. Rebuild api_tokens without actor_type or lobster_key_id FK, retaining human sessions only.
CREATE TABLE api_tokens_v2 (
  token_hash TEXT PRIMARY KEY,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

INSERT INTO api_tokens_v2 (token_hash, owner_uuid, created_at, expires_at)
SELECT token_hash, owner_uuid, created_at, expires_at
FROM api_tokens
WHERE actor_type = 'human';

DROP TABLE api_tokens;
ALTER TABLE api_tokens_v2 RENAME TO api_tokens;

CREATE INDEX IF NOT EXISTS idx_api_tokens_owner ON api_tokens(owner_uuid);
CREATE INDEX IF NOT EXISTS idx_api_tokens_expires ON api_tokens(expires_at);

-- 2. Safely drop lobster_keys now that zero foreign keys reference it.
DROP INDEX IF EXISTS idx_lobster_keys_owner;
DROP TABLE IF EXISTS lobster_keys;
