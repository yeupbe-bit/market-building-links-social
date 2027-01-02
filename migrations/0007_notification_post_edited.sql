-- Migration to allow 'post_edited' notification type in notifications table
CREATE TABLE IF NOT EXISTS notifications_new (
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

INSERT INTO notifications_new (id, user_id, type, title, message, post_id, ban_expires_at, is_read, read_at, created_at)
SELECT id, user_id, type, title, message, post_id, ban_expires_at, is_read, read_at, created_at
FROM notifications;

DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, id DESC) WHERE is_read = 0;
