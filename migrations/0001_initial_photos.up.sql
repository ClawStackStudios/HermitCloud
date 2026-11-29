-- HermitCloud Schema 0001: Sovereign Chronological Photos, Albums, Shares & Scoped LobsterKeys

CREATE TABLE IF NOT EXISTS users (
  uuid TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  key_hash TEXT NOT NULL UNIQUE,
  quota_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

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

CREATE TABLE IF NOT EXISTS api_tokens (
  token_hash TEXT PRIMARY KEY,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('human', 'agent')),
  lobster_key_id TEXT REFERENCES lobster_keys(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_tokens_owner ON api_tokens(owner_uuid);
CREATE INDEX IF NOT EXISTS idx_api_tokens_expires ON api_tokens(expires_at);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  dedup_hmac TEXT NOT NULL,
  media_kind TEXT NOT NULL CHECK (media_kind IN ('image', 'video')),
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  duration_ms INTEGER NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  captured_at_ms INTEGER NOT NULL,
  captured_year INTEGER NOT NULL,
  captured_month INTEGER NOT NULL CHECK (captured_month BETWEEN 1 AND 12),
  captured_day INTEGER NOT NULL CHECK (captured_day BETWEEN 1 AND 31),
  orig_blob_id TEXT NOT NULL UNIQUE,
  thumb_blob_id TEXT NOT NULL UNIQUE,
  wrapped_fek TEXT NOT NULL,
  private_exif TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  camera_label TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  is_favorite INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  trashed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(owner_uuid, dedup_hmac)
);

CREATE INDEX IF NOT EXISTS idx_assets_timeline
  ON assets(owner_uuid, trashed_at, archived_at, captured_at_ms DESC);

CREATE INDEX IF NOT EXISTS idx_assets_ymd
  ON assets(owner_uuid, trashed_at, archived_at, captured_year DESC, captured_month DESC, captured_day DESC);

CREATE INDEX IF NOT EXISTS idx_assets_favorites
  ON assets(owner_uuid, is_favorite, captured_at_ms DESC);

CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  created_by_actor TEXT NOT NULL DEFAULT 'human',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_albums_owner ON albums(owner_uuid, updated_at DESC);

CREATE TABLE IF NOT EXISTS album_assets (
  album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  added_at TEXT NOT NULL,
  PRIMARY KEY (album_id, asset_id)
);

CREATE INDEX IF NOT EXISTS idx_album_assets_asset ON album_assets(asset_id);

CREATE TABLE IF NOT EXISTS share_links (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  owner_uuid TEXT NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('asset', 'album')),
  target_id TEXT NOT NULL,
  title_public TEXT NOT NULL DEFAULT '',
  include_exif INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  revoked_at TEXT,
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_share_links_owner ON share_links(owner_uuid, created_at DESC);

CREATE TABLE IF NOT EXISTS share_items (
  share_id TEXT NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  share_wrapped_fek TEXT NOT NULL,
  share_sanitized_meta TEXT NOT NULL,
  PRIMARY KEY (share_id, asset_id)
);
