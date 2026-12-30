-- Additive, non-destructive migration for mbl_db
-- Adds optional recovery email support and 4-character verification/reset codes.
-- Safe to run once against the existing production D1 database.
-- (The Worker's ensureSchema() also checks PRAGMA table_info(users) automatically.)

ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1));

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
