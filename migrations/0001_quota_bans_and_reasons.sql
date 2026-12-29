-- Additive, non-destructive migration for mbl_db
-- Preserves all existing tables and saved builds (no DROP TABLE, TRUNCATE, or DELETE).
-- Safe to run once against the existing production D1 database.

-- 1. Minimal build metadata cache keyed by normalized build_id
CREATE TABLE IF NOT EXISTS build_cache (
  build_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  fetched_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Fast lookup for existing builds by build_id (avoids re-scraping on submission)
CREATE INDEX IF NOT EXISTS idx_posts_build_id ON posts (build_id);

-- 2. Reversible banned build author registry (scraped staticshiftracing.com author, NOT site user)
CREATE TABLE IF NOT EXISTS banned_build_authors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  reason TEXT NOT NULL DEFAULT '',
  banned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  banned_at INTEGER NOT NULL DEFAULT (unixepoch()),
  unbanned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  unbanned_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_banned_build_authors_active ON banned_build_authors (is_active, author_name);

-- 3. Additive audit log for extended moderation actions (unban_user, ban_author, unban_author)
--    so legacy moderation_actions CHECK constraints remain untouched.
CREATE TABLE IF NOT EXISTS moderation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('restore', 'remove', 'dismiss', 'ban_user', 'unban_user', 'ban_author', 'unban_author')),
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  target_author_name TEXT NOT NULL DEFAULT '',
  report_id INTEGER REFERENCES reports(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_moderation_events_created ON moderation_events (created_at DESC);

-- 4. Additive column for extended report reasons (e.g. 'nsfw_livery')
--    without recreating or dropping the existing reports table.
--    (Note: run this once; the Worker's ensureSchema() also checks PRAGMA table_info(reports) automatically.)
ALTER TABLE reports ADD COLUMN custom_reason TEXT NOT NULL DEFAU
LT '';
