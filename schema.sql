-- D1 Schema for Market Building Links (mbl_db)

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  email TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  is_banned INTEGER NOT NULL DEFAULT 0 CHECK (is_banned IN (0, 1)),
  banned_at INTEGER,
  ban_expires_at INTEGER,
  ban_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_users_banned_expires ON users (is_banned, ban_expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (email) WHERE email IS NOT NULL AND email != '';

CREATE TABLE IF NOT EXISTS verification_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
  target_email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_verification_codes_user_purpose ON verification_codes (user_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_codes_email_purpose ON verification_codes (target_email, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  build_id TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'quarantined', 'removed')),
  like_count INTEGER NOT NULL DEFAULT 0,
  favorite_count INTEGER NOT NULL DEFAULT 0,
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Index for "New" sort
CREATE INDEX IF NOT EXISTS idx_posts_new ON posts (status, created_at DESC, id DESC);

-- Index for "Popular" sort
CREATE INDEX IF NOT EXISTS idx_posts_popular ON posts (status, like_count DESC, created_at DESC);

-- Index for user's own posts
CREATE INDEX IF NOT EXISTS idx_posts_user ON posts (user_id, created_at DESC);

-- Index for fast build_id cache/duplicate lookup
CREATE INDEX IF NOT EXISTS idx_posts_build_id ON posts (build_id);

-- Minimal metadata cache keyed by normalized build_id
CREATE TABLE IF NOT EXISTS build_cache (
  build_id TEXT PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  fetched_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Reversible banned build author registry (scraped staticshiftracing.com author, NOT site user)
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

CREATE TABLE IF NOT EXISTS post_likes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, post_id)
);

CREATE INDEX IF NOT EXISTS idx_post_likes_post ON post_likes (post_id);

CREATE TABLE IF NOT EXISTS post_favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, post_id)
);

CREATE INDEX IF NOT EXISTS idx_post_favorites_post ON post_favorites (post_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_post_favorites_user ON post_favorites (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('spam', 'scam', 'malware', 'bad_link', 'nsfw_livery', 'other')),
  custom_reason TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (reporter_id, post_id)
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_post ON reports (post_id, status);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('restore', 'remove', 'dismiss', 'ban_user', 'unban_user', 'ban_author', 'unban_author')),
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  report_id INTEGER REFERENCES reports(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_moderation_actions_created ON moderation_actions (created_at DESC);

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

-- Additional indexes for WHERE, JOIN, and ORDER BY query performance
CREATE INDEX IF NOT EXISTS idx_posts_build_user ON posts (build_id, user_id);
CREATE INDEX IF NOT EXISTS idx_posts_status_id ON posts (status, id ASC);
CREATE INDEX IF NOT EXISTS idx_posts_user_status ON posts (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_banned ON users (is_banned, banned_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_banned_build_authors_active_date ON banned_build_authors (is_active, banned_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_reports_created ON reports (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_verification_codes_lookup ON verification_codes (user_id, purpose, target_email, used_at, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('post_removed', 'post_edited', 'user_banned', 'user_unbanned')),
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  ban_expires_at INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  read_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, id DESC) WHERE is_read = 0;

CREATE TABLE IF NOT EXISTS restricted_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  build_id TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  restricted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_restricted_links_build_id ON restricted_links (build_id);

CREATE TABLE IF NOT EXISTS link_update_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  new_build_id TEXT NOT NULL,
  new_url TEXT NOT NULL,
  new_title TEXT NOT NULL DEFAULT '',
  new_author_name TEXT NOT NULL DEFAULT '',
  new_image_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  review_notes TEXT NOT NULL DEFAULT '',
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_link_update_requests_status ON link_update_requests (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_link_update_requests_post ON link_update_requests (post_id, status);



