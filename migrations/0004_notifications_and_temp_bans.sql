-- Additive, non-destructive migration for mbl_db
-- Adds in-app moderation notifications with partial unread index.
-- Note: users.ban_expires_at, users.ban_reason, and idx_users_banned_expires
-- already exist in production D1 and are conditionally ensured by the Worker's ensureSchema().

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('post_removed', 'user_banned', 'user_unbanned')),
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  ban_expires_at INTEGER,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  read_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Inbox listing by user, newest first (supports cursor pagination via id without temp B-tree)
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, id DESC);

-- Partial index for minimal-read unread badge counts (scans 0 rows when caught up)
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, id DESC) WHERE is_read = 0;
