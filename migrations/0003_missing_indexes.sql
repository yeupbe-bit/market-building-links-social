-- Additive, non-destructive migration for mbl_db
-- Adds missing indexes for columns used in WHERE, JOIN, and ORDER BY clauses.

CREATE INDEX IF NOT EXISTS idx_posts_build_user ON posts (build_id, user_id);
CREATE INDEX IF NOT EXISTS idx_posts_status_id ON posts (status, id ASC);
CREATE INDEX IF NOT EXISTS idx_posts_user_status ON posts (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_banned ON users (is_banned, banned_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_banned_build_authors_active_date ON banned_build_authors (is_active, banned_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_reports_created ON reports (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_verification_codes_lookup ON verification_codes (user_id, purpose, target_email, used_at, created_at DESC, id DESC);
