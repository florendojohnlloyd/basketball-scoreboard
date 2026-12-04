-- LigaControl cloud backup schema (D1). Idempotent.
-- hw_hash and recovery_hash are HMAC-SHA256 keyed with the HASH_PEPPER secret.
CREATE TABLE IF NOT EXISTS installs (
  id               TEXT PRIMARY KEY,
  hw_hash          TEXT,
  venue_name       TEXT,
  app_version      TEXT,
  created_at       TEXT NOT NULL,
  last_backup_at   TEXT,
  recovery_hash    TEXT NOT NULL,
  recovery_enc     TEXT NOT NULL,
  key_blob_hw      TEXT,
  key_blob_rc      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_installs_hw ON installs(hw_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_installs_rc ON installs(recovery_hash);

-- Several live tokens per install (adopt ADDS one, never revokes); max 5. Eviction: never-used (oldest first), then LRU,
-- never a token used in the last 24 h.
CREATE TABLE IF NOT EXISTS install_tokens (
  token_hash    TEXT PRIMARY KEY,
  install_id    TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_tokens_install ON install_tokens(install_id);

CREATE TABLE IF NOT EXISTS backups (
  install_id  TEXT NOT NULL,
  name        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  sha256      TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (install_id, name)
);
CREATE INDEX IF NOT EXISTS idx_backups_created ON backups(install_id, created_at);

-- Encrypted backup bytes live in D1 (no R2): 512 KB chunks, read back in seq order. Written in the same batch as the
-- backups row, so a failed upload leaves nothing half-written.
CREATE TABLE IF NOT EXISTS backup_chunks (
  install_id  TEXT NOT NULL,
  name        TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  data        BLOB NOT NULL,
  PRIMARY KEY (install_id, name, seq)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket      TEXT NOT NULL,
  window      INTEGER NOT NULL,
  count       INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  PRIMARY KEY (bucket, window)
);
CREATE INDEX IF NOT EXISTS idx_rate_expires ON rate_limits(expires_at);
