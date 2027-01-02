-- Additive, non-destructive migration for mbl_db
-- Adds link_update_requests table so users can request a build link update
-- that requires admin approval while preserving likes and saves on the post.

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
