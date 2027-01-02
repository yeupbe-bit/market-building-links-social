-- Additive, non-destructive migration for mbl_db
-- Adds restricted_links table for blocking deleted build links from being reposted.

CREATE TABLE IF NOT EXISTS restricted_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  build_id TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  restricted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_restricted_links_build_id ON restricted_links (build_id);
