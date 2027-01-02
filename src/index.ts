export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GMAIL_RELAY_URL?: string;
  GMAIL_RELAY_SECRET?: string;
  APP_NAME?: string;
}

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  email: string | null;
  email_verified: number;
  role: "user" | "admin";
  is_banned: number;
  banned_at: number | null;
  ban_expires_at: number | null;
  ban_reason: string;
  created_at: number;
}

interface PublicUser {
  id: number;
  username: string;
  role: "user" | "admin";
  is_banned: number;
  created_at: number;
  email?: string | null;
  email_verified?: boolean;
}

interface PostRow {
  id: number;
  user_id: number;
  build_id: string;
  url: string;
  title: string;
  author_name: string;
  image_url: string;
  tags: string;
  notes: string;
  status: "active" | "quarantined" | "removed";
  like_count: number;
  favorite_count?: number;
  report_count: number;
  created_at: number;
  updated_at: number;
  username?: string;
  liked_by_me?: number;
  favorited_by_me?: number;
}

interface BuildCacheRow {
  build_id: string;
  title: string;
  author: string;
  image_url: string;
  fetched_at: number;
}

interface BuildMetadata {
  buildId: string;
  title: string;
  author: string;
  imageUrl: string;
  fetchedAt: number;
  cached: boolean;
}

interface BannedAuthorRow {
  id: number;
  author_name: string;
  is_active: number;
  reason: string;
  banned_by: number | null;
  banned_at: number;
  unbanned_by: number | null;
  unbanned_at: number | null;
  banned_by_username?: string | null;
}

type NotificationType = "post_removed" | "post_edited" | "user_banned" | "user_unbanned";

interface NotificationRow {
  id: number;
  user_id: number;
  type: NotificationType;
  title: string;
  message: string;
  post_id: number | null;
  ban_expires_at: number | null;
  is_read: number;
  read_at: number | null;
  created_at: number;
}

const SESSION_COOKIE_NAME = "mbl_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const PBKDF2_ITERATIONS = 100_000;
const REPORT_QUARANTINE_THRESHOLD = 3;
const FEED_PAGE_SIZE = 20;
const NOTIFICATIONS_PAGE_SIZE = 20;
const MAX_TEMP_BAN_HOURS = 87_600; // 10 years
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const SCRAPE_TIMEOUT_MS = 8_000;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;
const PRIVATE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;
const VERIFICATION_CODE_LENGTH = 4;
const VERIFICATION_CODE_TTL_SECONDS = 15 * 60; // 15 minutes
const VERIFICATION_CODE_RESEND_COOLDOWN_SECONDS = 60;
const VERIFICATION_CODE_MAX_ATTEMPTS = 5;
const VERIFICATION_CODE_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const VALID_REPORT_REASONS = new Set([
  "spam",
  "scam",
  "malware",
  "bad_link",
  "nsfw_livery",
  "other",
]);
const CAR_TAGS = new Set([
  "MATSUDOKI RUSE",
  "TOKAI PUBLIC A11",
  "TOKAI PUBLIC A20",
  "ROGUE DAJIBAN",
  "TAIKYU HUNTER 80",
  "FALCO CORONA",
  "TAIKYU RUNNER KAMINARI",
  "SAKURAI EIGHTY",
  "SAKURAI WEIGHTY",
  "KORUKU RE-Z F3",
  "SAKURAI HORIZON BN1",
  "SAKURAI WARBLER",
  "SAKURAI EIBLER",
  "LEISTUNG RL30",
  "BOKUSA BRC",
  "YAMAUCHI GEN V",
  "SAKURAI HORIZON BN4",
  "ROSENBERG RENNEN",
  "KORUKU RE-Z F4",
  "TAIKYU HYPRA",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  times: "\u00d7",
  deg: "\u00b0",
  bull: "\u2022",
  middot: "\u00b7",
};

let schemaReady: Promise<void> | null = null;
let reportsSupportsNsfwReason = false;

function ensureSchema(db: D1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const statements = [
        `CREATE TABLE IF NOT EXISTS users (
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
        )`,
        `CREATE TABLE IF NOT EXISTS verification_codes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
          target_email TEXT NOT NULL,
          code_hash TEXT NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          expires_at INTEGER NOT NULL,
          used_at INTEGER,
          created_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
        `CREATE INDEX IF NOT EXISTS idx_verification_codes_user_purpose ON verification_codes (user_id, purpose, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_verification_codes_email_purpose ON verification_codes (target_email, purpose, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expires_at INTEGER NOT NULL,
          created_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
        `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id)`,
        `CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at)`,
        `CREATE TABLE IF NOT EXISTS posts (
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
        )`,
        `CREATE INDEX IF NOT EXISTS idx_posts_new ON posts (status, created_at DESC, id DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_posts_popular ON posts (status, like_count DESC, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_posts_user ON posts (user_id, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_posts_build_id ON posts (build_id)`,
        `CREATE TABLE IF NOT EXISTS build_cache (
          build_id TEXT PRIMARY KEY,
          title TEXT NOT NULL DEFAULT '',
          author TEXT NOT NULL DEFAULT '',
          image_url TEXT NOT NULL DEFAULT '',
          fetched_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
        `CREATE TABLE IF NOT EXISTS banned_build_authors (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          author_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
          is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          reason TEXT NOT NULL DEFAULT '',
          banned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          banned_at INTEGER NOT NULL DEFAULT (unixepoch()),
          unbanned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          unbanned_at INTEGER
        )`,
        `CREATE INDEX IF NOT EXISTS idx_banned_build_authors_active ON banned_build_authors (is_active, author_name)`,
        `CREATE TABLE IF NOT EXISTS restricted_links (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          build_id TEXT NOT NULL UNIQUE,
          url TEXT NOT NULL DEFAULT '',
          reason TEXT NOT NULL DEFAULT '',
          restricted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
          created_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
        `CREATE INDEX IF NOT EXISTS idx_restricted_links_build_id ON restricted_links (build_id)`,
        `CREATE TABLE IF NOT EXISTS link_update_requests (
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
        )`,
        `CREATE INDEX IF NOT EXISTS idx_link_update_requests_status ON link_update_requests (status, created_at DESC, id DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_link_update_requests_post ON link_update_requests (post_id, status)`,
        `CREATE TABLE IF NOT EXISTS post_likes (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL DEFAULT (unixepoch()),
          PRIMARY KEY (user_id, post_id)
        )`,
        `CREATE INDEX IF NOT EXISTS idx_post_likes_post ON post_likes (post_id)`,
        `CREATE TABLE IF NOT EXISTS post_favorites (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL DEFAULT (unixepoch()),
          PRIMARY KEY (user_id, post_id)
        )`,
        `CREATE INDEX IF NOT EXISTS idx_post_favorites_post ON post_favorites (post_id, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_post_favorites_user ON post_favorites (user_id, created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS reports (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
          reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          reason TEXT NOT NULL CHECK (reason IN ('spam', 'scam', 'malware', 'bad_link', 'nsfw_livery', 'other')),
          custom_reason TEXT NOT NULL DEFAULT '',
          details TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
          created_at INTEGER NOT NULL DEFAULT (unixepoch()),
          UNIQUE (reporter_id, post_id)
        )`,
        `CREATE INDEX IF NOT EXISTS idx_reports_status ON reports (status, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_reports_post ON reports (post_id, status)`,
        `CREATE TABLE IF NOT EXISTS moderation_actions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          action TEXT NOT NULL CHECK (action IN ('restore', 'remove', 'dismiss', 'ban_user', 'unban_user', 'ban_author', 'unban_author')),
          post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
          target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          report_id INTEGER REFERENCES reports(id) ON DELETE SET NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
        `CREATE INDEX IF NOT EXISTS idx_moderation_actions_created ON moderation_actions (created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS moderation_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          action TEXT NOT NULL CHECK (action IN ('restore', 'remove', 'dismiss', 'ban_user', 'unban_user', 'ban_author', 'unban_author')),
          post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
          target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          target_author_name TEXT NOT NULL DEFAULT '',
          report_id INTEGER REFERENCES reports(id) ON DELETE SET NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
        `CREATE INDEX IF NOT EXISTS idx_moderation_events_created ON moderation_events (created_at DESC)`,
        `CREATE TABLE IF NOT EXISTS notifications (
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
        )`,
        `CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, id DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, id DESC) WHERE is_read = 0`,
      ];
      await db.batch(statements.map((sql) => db.prepare(sql)));

      // Safe one-time migration to allow 'post_edited' notification type on existing D1 tables
      const notifTable = await db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifications' LIMIT 1")
        .first<{ sql: string }>();
      if (notifTable?.sql && !notifTable.sql.includes("post_edited")) {
        await db.batch([
          db.prepare(
            `CREATE TABLE IF NOT EXISTS notifications_new (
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
            )`
          ),
          db.prepare(
            `INSERT INTO notifications_new (id, user_id, type, title, message, post_id, ban_expires_at, is_read, read_at, created_at)
             SELECT id, user_id, type, title, message, post_id, ban_expires_at, is_read, read_at, created_at FROM notifications`
          ),
          db.prepare("DROP TABLE notifications"),
          db.prepare("ALTER TABLE notifications_new RENAME TO notifications"),
          db.prepare("CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications (user_id, id DESC)"),
          db.prepare("CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications (user_id, id DESC) WHERE is_read = 0"),
        ]);
      }

      // Safe additive column migration for existing production users table
      const userCols = await db.prepare("PRAGMA table_info(users)").all<{ name: string }>();
      const userColNames = new Set((userCols.results ?? []).map((c) => c.name));
      if (!userColNames.has("email")) {
        await db.prepare("ALTER TABLE users ADD COLUMN email TEXT").run();
      }
      if (!userColNames.has("email_verified")) {
        await db.prepare("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0").run();
      }
      if (!userColNames.has("ban_expires_at")) {
        await db.prepare("ALTER TABLE users ADD COLUMN ban_expires_at INTEGER").run();
      }
      if (!userColNames.has("ban_reason")) {
        await db.prepare("ALTER TABLE users ADD COLUMN ban_reason TEXT NOT NULL DEFAULT ''").run();
      }
      await db.batch([
        db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_unique ON users (email) WHERE email IS NOT NULL AND email != ''"),
        db.prepare("CREATE INDEX IF NOT EXISTS idx_users_banned_expires ON users (is_banned, ban_expires_at)"),
      ]);

      // Safe additive column migration for existing production posts table
      const postCols = await db.prepare("PRAGMA table_info(posts)").all<{ name: string }>();
      const hasFavCount = (postCols.results ?? []).some((c) => c.name === "favorite_count");
      if (!hasFavCount) {
        await db.prepare("ALTER TABLE posts ADD COLUMN favorite_count INTEGER NOT NULL DEFAULT 0").run();
      }

      // Safe additive column migration for existing production reports table
      const reportCols = await db.prepare("PRAGMA table_info(reports)").all<{ name: string }>();
      const hasCustomReason = (reportCols.results ?? []).some((c) => c.name === "custom_reason");
      if (!hasCustomReason) {
        await db.prepare("ALTER TABLE reports ADD COLUMN custom_reason TEXT NOT NULL DEFAULT ''").run();
      }

      // Detect whether existing reports table CHECK constraint allows 'nsfw_livery' directly
      const reportTableMeta = await db
        .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'reports'")
        .first<{ sql: string | null }>();
      reportsSupportsNsfwReason = Boolean(reportTableMeta?.sql?.includes("nsfw_livery"));
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

const POST_COLUMNS =
  "id, user_id, build_id, url, title, author_name, image_url, tags, notes, status, like_count, favorite_count, report_count, created_at, updated_at";
const P_POST_COLUMNS =
  "p.id, p.user_id, p.build_id, p.url, p.title, p.author_name, p.image_url, p.tags, p.notes, p.status, p.like_count, p.favorite_count, p.report_count, p.created_at, p.updated_at";
const MAX_JSON_BODY_BYTES = 16 * 1024; // 16 KB default body cap

// Lightweight per-isolate rate limiter (best-effort; NOT shared across isolates/PoPs).
// For globally consistent or durable limits, use Cloudflare Rate Limiting bindings or Durable Objects.
interface RateLimitBucket {
  count: number;
  resetAt: number;
  lastAt: number;
}
const rateLimitBuckets = new Map<string, RateLimitBucket>();
let lastRateLimitPruneAt = 0;

function getClientIp(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get("X-Forwarded-For");
  if (xff && xff.trim()) return xff.split(",")[0].trim();
  return "unknown";
}

function pruneRateLimitBuckets(now: number): void {
  if (now - lastRateLimitPruneAt < 60_000 && rateLimitBuckets.size < 2000) return;
  lastRateLimitPruneAt = now;
  for (const [key, bucket] of rateLimitBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateLimitBuckets.delete(key);
    }
  }
}

function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  minCooldownMs = 0
): { allowed: true } | { allowed: false; response: Response } {
  const now = Date.now();
  pruneRateLimitBuckets(now);

  let bucket = rateLimitBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs, lastAt: 0 };
    rateLimitBuckets.set(key, bucket);
  }

  if (minCooldownMs > 0 && bucket.lastAt > 0 && now - bucket.lastAt < minCooldownMs) {
    const retryAfterSec = Math.max(1, Math.ceil((minCooldownMs - (now - bucket.lastAt)) / 1000));
    return {
      allowed: false,
      response: jsonResponse(
        { error: "Too many requests. Please slow down." },
        429,
        { "Retry-After": String(retryAfterSec) }
      ),
    };
  }

  if (bucket.count >= maxRequests) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return {
      allowed: false,
      response: jsonResponse(
        { error: "Too many requests. Please try again shortly." },
        429,
        { "Retry-After": String(retryAfterSec) }
      ),
    };
  }

  bucket.count += 1;
  bucket.lastAt = now;
  return { allowed: true };
}

function jsonResponse(data: unknown, status = 200, headers?: HeadersInit): Response {
  const h = new Headers(headers);
  h.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, headers: h });
}

function errorResponse(message: string, status = 400, headers?: HeadersInit): Response {
  return jsonResponse({ error: message }, status, headers);
}

async function readJsonBody<T extends Record<string, unknown>>(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES
): Promise<T | null> {
  const clHeader = request.headers.get("Content-Length");
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) return null;
  }
  try {
    const text = await request.text();
    if (!text || !text.trim() || text.length > maxBytes) return null;
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    return data as T;
  } catch {
    return null;
  }
}

async function readOptionalJsonBody<T extends Record<string, unknown>>(
  request: Request,
  maxBytes = 1024
): Promise<{ ok: true; data: T | null } | { ok: false }> {
  const clHeader = request.headers.get("Content-Length");
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) return { ok: false };
    if (cl === 0) return { ok: true, data: null };
  }
  try {
    const text = await request.text();
    if (!text || !text.trim()) return { ok: true, data: null };
    if (text.length > maxBytes) return { ok: false };
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) return { ok: false };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false };
  }
}

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = "";
  for (let i = 0; i < arr.length; i++) {
    out += arr[i].toString(16).padStart(2, "0");
  }
  return out;
}

function fromHex(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return toHex(digest);
}

function generateSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(derivedBits)}`;
}

async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || !salt || !expected) return false;

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    expected.length * 8
  );
  return timingSafeEqual(new Uint8Array(derivedBits), expected);
}

function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get("Cookie");
  if (!header) return {};
  const cookies: Record<string, string> = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function buildSessionCookie(token: string, maxAgeSeconds: number): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (maxAgeSeconds <= 0) {
    parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  }
  return parts.join("; ");
}

function toPublicUser(u: UserRow): PublicUser {
  return {
    id: u.id,
    username: u.username,
    role: u.role,
    is_banned: u.is_banned,
    created_at: u.created_at,
  };
}

function toSelfUser(u: UserRow): PublicUser {
  return {
    ...toPublicUser(u),
    email: u.email ?? null,
    email_verified: Boolean(u.email && u.email_verified === 1),
  };
}

function formatUtcTimestamp(unixSeconds: number): string {
  return `${new Date(unixSeconds * 1000).toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

function buildBannedUserPayload(banReason: string | null | undefined, banExpiresAt: number | null | undefined) {
  const cleanReason = String(banReason ?? "").trim();
  const expiresAt = banExpiresAt != null && Number.isFinite(Number(banExpiresAt)) ? Number(banExpiresAt) : null;
  const isTemporary = expiresAt !== null;
  const parts: string[] = [
    isTemporary ? "Your account is temporarily suspended." : "Your account has been banned.",
  ];
  if (cleanReason) parts.push(`Reason: ${cleanReason}`);
  if (expiresAt !== null) parts.push(`Expires: ${formatUtcTimestamp(expiresAt)}.`);
  return {
    error: parts.join(" "),
    code: "USER_BANNED",
    ban_reason: cleanReason,
    ban_expires_at: expiresAt,
    is_temporary: isTemporary,
  };
}

function createNotificationStmt(
  db: D1Database,
  params: {
    userId: number;
    type: NotificationType;
    title: string;
    message?: string;
    postId?: number | null;
    banExpiresAt?: number | null;
  }
) {
  return db
    .prepare(
      `INSERT INTO notifications (user_id, type, title, message, post_id, ban_expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(
      params.userId,
      params.type,
      params.title.slice(0, 160),
      String(params.message ?? "").trim().slice(0, 500),
      params.postId ?? null,
      params.banExpiresAt ?? null
    );
}

async function getUnreadNotificationCount(db: D1Database, userId: number): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0")
    .bind(userId)
    .first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

async function liftExpiredBan(db: D1Database, userId: number): Promise<void> {
  await db
    .prepare("UPDATE users SET is_banned = 0, banned_at = NULL, ban_expires_at = NULL, ban_reason = '' WHERE id = ?")
    .bind(userId)
    .run();
}

async function getAuthenticatedUserWithMeta(
  request: Request,
  env: Env,
  includeUnreadCount = false
): Promise<{ user: UserRow; unreadNotifications: number } | null> {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const unreadSelect = includeUnreadCount
    ? ", (SELECT COUNT(*) FROM notifications n WHERE n.user_id = u.id AND n.is_read = 0) AS unread_notifications"
    : "";
  const row = await env.DB.prepare(
    `SELECT u.id, u.username, u.password_hash, u.email, u.email_verified, u.role,
            u.is_banned, u.banned_at, u.ban_expires_at, u.ban_reason, u.created_at,
            s.expires_at${unreadSelect}
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first<UserRow & { expires_at: number; unread_notifications?: number }>();

  if (!row) return null;

  const now = Math.floor(Date.now() / 1000);
  if (row.expires_at <= now) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }

  if (row.is_banned === 1) {
    if (row.ban_expires_at !== null && row.ban_expires_at <= now) {
      await liftExpiredBan(env.DB, row.id);
      row.is_banned = 0;
      row.banned_at = null;
      row.ban_expires_at = null;
      row.ban_reason = "";
    } else {
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
      return null;
    }
  }

  return {
    user: row,
    unreadNotifications: Number(row.unread_notifications ?? 0),
  };
}

async function getAuthenticatedUser(request: Request, env: Env): Promise<UserRow | null> {
  const auth = await getAuthenticatedUserWithMeta(request, env, false);
  return auth ? auth.user : null;
}

async function createSession(userId: number, env: Env): Promise<string> {
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  await env.DB.prepare(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)"
  )
    .bind(userId, tokenHash, expiresAt)
    .run();
  return token;
}

function normalizeEmail(raw: unknown): string | null {
  const val = String(raw ?? "").trim().toLowerCase();
  if (!val || val.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val)) return null;
  return val;
}

function normalizeVerificationCode(raw: unknown): string | null {
  const val = String(raw ?? "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (val.length !== VERIFICATION_CODE_LENGTH) return null;
  return val;
}

function generateVerificationCode(): string {
  const alphabetLen = VERIFICATION_CODE_ALPHABET.length; // 36
  const limit = 256 - (256 % alphabetLen); // 252, unbiased rejection sampling
  let code = "";
  const buf = new Uint8Array(16);
  while (code.length < VERIFICATION_CODE_LENGTH) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && code.length < VERIFICATION_CODE_LENGTH; i++) {
      if (buf[i] < limit) {
        code += VERIFICATION_CODE_ALPHABET[buf[i] % alphabetLen];
      }
    }
  }
  return code;
}

async function hashVerificationCode(
  code: string,
  userId: number,
  purpose: "email_verify" | "password_reset",
  email: string
): Promise<string> {
  return sha256Hex(`${purpose}:${userId}:${email.toLowerCase()}:${code.toUpperCase()}`);
}

function isEmailDeliveryConfigured(env: Env): boolean {
  return Boolean(
    env.GMAIL_RELAY_URL &&
    env.GMAIL_RELAY_URL.trim() &&
    env.GMAIL_RELAY_SECRET &&
    env.GMAIL_RELAY_SECRET.trim()
  );
}

function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendTransactionalEmail(
  env: Env,
  params: { to: string; subject: string; text: string; html: string }
): Promise<{ ok: true } | { ok: false; error: string; notConfigured?: boolean }> {
  const relayUrl = (env.GMAIL_RELAY_URL || "").trim();
  const relaySecret = (env.GMAIL_RELAY_SECRET || "").trim();

  if (!relayUrl || !relaySecret) {
    return {
      ok: false,
      notConfigured: true,
      error: "Email sending is not configured yet. Set GMAIL_RELAY_URL and GMAIL_RELAY_SECRET.",
    };
  }

  try {
    const res = await fetch(relayUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        secret: relaySecret,
        to: params.to,
        subject: params.subject,
        body: params.text,
      }),
    });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      console.error("Gmail relay send failed:", res.status, bodyText);
      return { ok: false, error: `Email relay rejected request (${res.status}).` };
    }
    return { ok: true };
  } catch (err) {
    console.error("Gmail relay fetch error:", err);
    return { ok: false, error: "Could not reach email relay." };
  }
}

function parseStrictBuildUrl(raw: string): { buildId: string; url: string } | null {
  let candidate = String(raw || "").trim();
  if (!candidate) return null;

  const md = candidate.match(/^\[[^\]]*\]\((https?:\/\/[^\s)]+)\)$/i);
  if (md) candidate = md[1];
  if (/^(?:www\.)?staticshiftracing\.com\/b\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  if (host !== "staticshiftracing.com") return null;

  const match = parsed.pathname.match(/^\/b\/([A-Za-z0-9_-]+)\/?$/);
  if (!match || !match[1]) return null;

  const buildId = match[1];
  return {
    buildId,
    url: `https://www.staticshiftracing.com/b/${buildId}/`,
  };
}

function sanitizeHttpUrl(raw: unknown): string {
  const val = String(raw ?? "").trim();
  if (!val) return "";
  try {
    const u = new URL(val);
    if (u.protocol === "http:" || u.protocol === "https:") {
      return u.toString().slice(0, 500);
    }
  } catch {
    // ignore invalid URL
  }
  return "";
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const tag = String(item ?? "").trim().replace(/\s+/g, " ").slice(0, 32);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 10) break;
  }
  return out;
}

function hasCarTag(tags: string[]): boolean {
  return tags.some((tag) => CAR_TAGS.has(tag.trim().replace(/\s+/g, " ").toUpperCase()));
}

function normalizeBuildAuthorName(raw: unknown): string | null {
  const val = String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!val) return null;
  if (/^(?:www\.)?staticshiftracing\.com$/i.test(val)) return null;
  return val;
}

async function isBuildAuthorBanned(db: D1Database, authorName: unknown): Promise<string | null> {
  const normalized = normalizeBuildAuthorName(authorName);
  if (!normalized) return null;
  const row = await db
    .prepare(
      `SELECT author_name
       FROM banned_build_authors
       WHERE author_name = ? COLLATE NOCASE AND is_active = 1
       LIMIT 1`
    )
    .bind(normalized)
    .first<{ author_name: string }>();
  return row ? row.author_name : null;
}

function bannedAuthorResponse(authorName: string): Response {
  return jsonResponse(
    {
      error: `Posting builds from banned author "${authorName}" is not allowed. Please use another build link.`,
      code: "AUTHOR_BANNED",
      author: authorName,
    },
    403
  );
}

async function isLinkRestricted(db: D1Database, buildId: string): Promise<boolean> {
  if (!buildId) return false;
  const row = await db
    .prepare("SELECT 1 AS ok FROM restricted_links WHERE build_id = ? LIMIT 1")
    .bind(buildId)
    .first<{ ok: number }>();
  return Boolean(row);
}

function restrictedLinkResponse(): Response {
  return jsonResponse(
    {
      error: "This build link has been restricted by an admin and cannot be posted.",
      code: "LINK_RESTRICTED",
    },
    403
  );
}

function decodeHtmlEntities(value: string): string {
  return String(value ?? "")
    .replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, entity: string) => {
      if (entity[0] === "#") {
        const isHex = entity[1] === "x" || entity[1] === "X";
        const digits = isHex ? entity.slice(2) : entity.slice(1);
        const codePoint = parseInt(digits, isHex ? 16 : 10);
        if (
          !Number.isFinite(codePoint) ||
          codePoint <= 0 ||
          codePoint > 0x10ffff ||
          (codePoint >= 0xd800 && codePoint <= 0xdfff)
        ) {
          return match;
        }
        return String.fromCodePoint(codePoint);
      }
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, entity)
        ? NAMED_ENTITIES[entity]
        : match;
    })
    .trim();
}

function parseHtmlAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(tag))) {
    const key = match[1].toLowerCase();
    if (key in attrs) continue;
    attrs[key] = match[2] ?? match[3] ?? match[4] ?? "";
  }
  return attrs;
}

function parseHeadMeta(html: string): Record<string, string> {
  const headClose = html.search(/<\/head\s*>/i);
  const bodyOpen = html.search(/<body\b/i);
  let end = html.length;
  if (headClose !== -1) end = headClose;
  else if (bodyOpen !== -1) end = bodyOpen;
  const head = html.slice(0, end);

  const byName: Record<string, string> = {};
  const byProperty: Record<string, string> = {};
  const tagRe = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(head))) {
    const attrs = parseHtmlAttributes(match[0]);
    const rawKey = (attrs.name || attrs.property || "").toLowerCase();
    if (!rawKey) continue;
    const target = attrs.name ? byName : byProperty;
    if (rawKey in target) continue;
    target[rawKey] = decodeHtmlEntities(attrs.content || "");
  }
  const meta: Record<string, string> = { ...byProperty };
  for (const key of Object.keys(byName)) {
    if (byName[key]) meta[key] = byName[key];
  }
  return meta;
}

async function readCappedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel error
      }
      throw new Error("Upstream build page is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(out);
}

function extractBuildMetadataFromHtml(
  html: string,
  cleanUrl: string,
  buildId: string
): Omit<BuildMetadata, "cached"> {
  const meta = parseHeadMeta(html);
  const ogTitle = meta["og:title"] || "";
  const ogDescription = meta["og:description"] || "";

  // Prefer the full-resolution image URL from data-full-src on the SSR hero element
  let imageUrl = "";
  const fullSrcMatch = html.match(/class="[^"]*\bssr-hero\b[^"]*"[^>]*\bdata-full-src="([^"]+)"/i)
    ?? html.match(/\bdata-full-src="([^"]+)"/i);
  if (fullSrcMatch && fullSrcMatch[1]) {
    imageUrl = decodeHtmlEntities(fullSrcMatch[1]);
  }
  if (!imageUrl) {
    imageUrl = meta["og:image"] || meta["twitter:image:src"] || meta["twitter:image"] || "";
  }
  if (imageUrl && !/^https?:\/\//i.test(imageUrl)) {
    try {
      imageUrl = new URL(imageUrl, cleanUrl).href;
    } catch {
      imageUrl = "";
    }
  }
  imageUrl = sanitizeHttpUrl(imageUrl);

  const titleTag = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  const rawTitle = ogTitle || (titleTag ? decodeHtmlEntities(titleTag[1]) : "");

  // Extract scraped build author from HTML/meta
  let author = "";
  const accentAuthorMatch = html.match(/class="ssr-title"[^>]*>.*?<span[^>]*class="accent-text"[^>]*>([^<]+)<\/span>\s*shared\s+a\s+build/is);
  if (accentAuthorMatch && accentAuthorMatch[1]) {
    const cand = decodeHtmlEntities(accentAuthorMatch[1]).trim();
    if (cand && !/^static\s+shift/i.test(cand) && cand.length < 80) {
      author = cand;
    }
  }

  if (!author) {
    const sources = [rawTitle, ogDescription, html];
    const authorPatterns = [
      /^(.+?)['\u2019]s\s+build\b/i,
      /check\s+out\s+(.+?)['\u2019]s\s+build\b/i,
      /([A-Za-z0-9_.-]+)\s+shared\s+a\s+build/i,
    ];
    outer: for (const src of sources) {
      if (!src) continue;
      for (const re of authorPatterns) {
        const m = src.match(re);
        if (m && m[1]) {
          const cand = decodeHtmlEntities(m[1]).replace(/[._-]+$/, "").trim();
          if (cand && !/^static\s+shift/i.test(cand) && cand.length < 80) {
            author = cand;
            break outer;
          }
        }
      }
    }
  }

  if (!author) author = "www.staticshiftracing.com";

  let title = rawTitle.trim();
  const isGeneric = /^(static\s+shift\s+racing|staticshiftracing\.com)$/i.test(title);
  if ((!title || isGeneric) && author !== "www.staticshiftracing.com") {
    title = `${author}'s Build`;
  }
  if (!title) title = "Shared Build";

  return {
    buildId,
    title: title.slice(0, 120),
    author: author.slice(0, 80),
    imageUrl,
    fetchedAt: Math.floor(Date.now() / 1000),
  };
}

async function getCachedBuildMetadata(db: D1Database, buildId: string): Promise<BuildMetadata | null> {
  const cached = await db
    .prepare(
      "SELECT build_id, title, author, image_url, fetched_at FROM build_cache WHERE build_id = ? LIMIT 1"
    )
    .bind(buildId)
    .first<BuildCacheRow>();

  if (cached) {
    return {
      buildId: cached.build_id,
      title: cached.title,
      author: cached.author,
      imageUrl: cached.image_url,
      fetchedAt: cached.fetched_at,
      cached: true,
    };
  }

  // Also reuse existing saved posts as cache (avoids re-scraping pre-migration builds)
  const existingPost = await db
    .prepare(
      `SELECT build_id, title, author_name, image_url, created_at
       FROM posts
       WHERE build_id = ?
       ORDER BY id DESC
       LIMIT 1`
    )
    .bind(buildId)
    .first<{
      build_id: string;
      title: string;
      author_name: string;
      image_url: string;
      created_at: number;
    }>();

  if (existingPost && (existingPost.title || existingPost.author_name || existingPost.image_url)) {
    const fetchedAt = existingPost.created_at || Math.floor(Date.now() / 1000);
    await db
      .prepare(
        `INSERT OR IGNORE INTO build_cache (build_id, title, author, image_url, fetched_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(
        existingPost.build_id,
        existingPost.title || "",
        existingPost.author_name || "",
        existingPost.image_url || "",
        fetchedAt
      )
      .run();

    return {
      buildId: existingPost.build_id,
      title: existingPost.title || "Shared Build",
      author: existingPost.author_name || "www.staticshiftracing.com",
      imageUrl: existingPost.image_url || "",
      fetchedAt,
      cached: true,
    };
  }

  return null;
}

async function scrapeStaticShiftBuild(parsedUrl: {
  buildId: string;
  url: string;
}): Promise<{ ok: true; meta: Omit<BuildMetadata, "cached"> } | { ok: false; status: number; error: string }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SCRAPE_TIMEOUT_MS);
  try {
    const upstream = await fetch(parsedUrl.url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
      signal: controller.signal,
    });

    if (upstream.status === 404) {
      return { ok: false, status: 404, error: "Build not found (404)." };
    }
    if (!upstream.ok) {
      return { ok: false, status: 502, error: `Failed to fetch build data (${upstream.status}).` };
    }

    const html = await readCappedText(upstream, MAX_HTML_BYTES);
    const meta = extractBuildMetadataFromHtml(html, parsedUrl.url, parsedUrl.buildId);
    return { ok: true, meta };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort ? "Timed out fetching build data." : "Failed to fetch build data from Static Shift Racing.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function getOrFetchBuildMetadata(
  env: Env,
  parsedUrl: { buildId: string; url: string },
  forceRefresh = false
): Promise<{ ok: true; meta: BuildMetadata } | { ok: false; status: number; error: string }> {
  // Always check DB cache for buildId BEFORE calling fetch() on staticshiftracing.com
  if (!forceRefresh) {
    const cached = await getCachedBuildMetadata(env.DB, parsedUrl.buildId);
    if (cached) {
      return { ok: true, meta: cached };
    }
  }

  const scraped = await scrapeStaticShiftBuild(parsedUrl);
  if (!scraped.ok) {
    return scraped;
  }

  const { buildId, title, author, imageUrl, fetchedAt } = scraped.meta;
  await env.DB.prepare(
    `INSERT INTO build_cache (build_id, title, author, image_url, fetched_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(build_id) DO UPDATE SET
       title = excluded.title,
       author = excluded.author,
       image_url = excluded.image_url,
       fetched_at = excluded.fetched_at`
  )
    .bind(buildId, title, author, imageUrl, fetchedAt)
    .run();

  return {
    ok: true,
    meta: { buildId, title, author, imageUrl, fetchedAt, cached: false },
  };
}

function recordModerationEventStmt(
  db: D1Database,
  params: {
    adminId: number;
    action: "restore" | "remove" | "dismiss" | "ban_user" | "unban_user" | "ban_author" | "unban_author";
    postId?: number | null;
    targetUserId?: number | null;
    targetAuthorName?: string;
    reportId?: number | null;
    notes?: string;
  }
) {
  return db
    .prepare(
      `INSERT INTO moderation_events (admin_id, action, post_id, target_user_id, target_author_name, report_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      params.adminId,
      params.action,
      params.postId ?? null,
      params.targetUserId ?? null,
      params.targetAuthorName ?? "",
      params.reportId ?? null,
      params.notes ?? ""
    );
}

function randomIntInclusive(min: number, max: number): number {
  if (max <= min) return min;
  const range = max - min + 1;
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return min + (arr[0] % range);
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomIntInclusive(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// --- Content Safety Regex Filters (usernames & notes) ---

const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const USERNAME_FORMAT_RE = /^[a-zA-Z0-9_-]{3,32}$/;

// Blocked severe slurs & hate speech (checked against normalized & separator-stripped text)
const BLOCKED_SLUR_PATTERNS: RegExp[] = [
  /\bn[i1!|l]+g+[e3a4@]*r+s?\b/i,
  /\bn[i1!|l]+g+a+s?\b/i,
  /\bf[a4@]+g+[o0]*t+s?\b/i,
  /\bf[a4@]+g+s?\b/i,
  /\bk[i1!|]+k[e3]+s?\b/i,
  /\bch[i1!|]+n+k+s?\b/i,
  /\bg[o0]{2,}k+s?\b/i,
  /\bsp[i1!|]+c+k?s?\b/i,
  /\bw[e3]+tb[a4@]+ck+s?\b/i,
  /\btr[a4@]+n+y+\b/i,
  /\btr[a4@]+n+i+[e3]+s?\b/i,
  /\br[e3]+t[a4@]+rd(?:ed|s)?\b/i,
  /\bc[o0]{2,}n+s?\b/i,
  /\bd[y1!|]+k[e3]+s?\b/i,
  /\bn[a4@]+z[i1!|]+s?\b/i,
  /\bh[i1!|]+tl[e3]+r+\b/i,
  /\bkkk\b/i,
];

// Blocked swear & offensive words (word-boundary matched on normalized text to avoid false positives like "classic", "shift", "grape")
const BLOCKED_PROFANITY_PATTERNS: RegExp[] = [
  /\bf+[\s._-]*u+[\s._-]*c+[\s._-]*k+(?:er|ers|ed|ing|s|head|face|wit|tard|off)?\b/i,
  /\bmoth?e?r?[\s._-]*f+u+c+k+(?:er|ers|ing|ed|s)?\b/i,
  /\bsh+[i1!|]+t+(?:ty|ter|ting|ted|s|head|hole|show|post|stain)?\b/i,
  /\bb+[i1!|]+t+c+h+(?:es|ed|ing|y)?\b/i,
  /\bc+u+n+t+s?\b/i,
  /\b[a4@]+s+s+h+[o0]+l+[e3]+s?\b/i,
  /\b[a4@]+s+s+(?:hat|wipe|face|clown|bag)?\b/i,
  /\bd+[i1!|]+c+k+(?:s|head|bag|face|wad|weed)?\b/i,
  /\bc+[o0]+c+k+(?:s|sucker|suckers|sucking|head)?\b/i,
  /\bp+u+s+s+(?:y|ies)\b/i,
  /\bsl+u+t+s?\b/i,
  /\bwh+[o0]+r+[e3]+s?\b/i,
  /\bb+[a4@]+s+t+[a4@]+r+d+s?\b/i,
  /\bd+[a4@]+m+n+(?:ed|it)?\b/i,
  /\bcr+[a4@]+p+(?:py|ped|ping|s)?\b/i,
  /\bp+[i1!|]+s+s+(?:ed|es|ing|off)?\b/i,
  /\bw+[a4@]+n+k+(?:er|ers|ing|s)?\b/i,
  /\btw+[a4@]+t+s?\b/i,
  /\bp+[e3]+n+[i1!|]+s+\b/i,
  /\bv+[a4@]+g+[i1!|]+n+[a4@]+\b/i,
  /\bp+[o0]+r+n+(?:o|ography|hub)?\b/i,
  /\br+[a4@]+p+[e3]+(?:d|r|rs|s|ist|ists)?\b/i,
  /\bkys\b/i,
  /\bkill[\s._-]*yourself\b/i,
  /\bneck[\s._-]*yourself\b/i,
  /\bgo[\s._-]*die\b/i,
  /\bputa(?:ng(?:ina)?)?\b/i,
  /\bgago\b/i,
  /\btangina\b/i,
  /\bbobo\b/i,
  /\btanga\b/i,
  /\bulol\b/i,
  /\btarantado\b/i,
];

// Compact slur substrings caught even when obfuscated without spaces (e.g. "x_n1gg3r_x")
const COMPACT_SLUR_PATTERNS: RegExp[] = [
  /n[i1]+g+e*r/,
  /n[i1]+g+a+/,
  /f[a4]+g+o+t/,
  /r[e3]+t[a4]+rd/,
  /ch[i1]+nk/,
  /w[e3]+tb[a4]+ck/,
  /tr[a4]+nn[yi1]/,
  /k[i1]+ll+yourself/,
  /m[o0]+th[e3]*rfuck/,
  /p[u]+t[a4]+ng[i1]+n[a4]+/,
];

function normalizeForModeration(input: string): { spaced: string; compact: string } {
  const cleaned = String(input ?? "")
    .replace(ZERO_WIDTH_RE, "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

  const leet = cleaned
    .replace(/[@4]/g, "a")
    .replace(/3/g, "e")
    .replace(/[1!|]/g, "i")
    .replace(/0/g, "o")
    .replace(/[$5]/g, "s")
    .replace(/7/g, "t")
    .replace(/8/g, "b");

  // Keep word boundaries for underscores/dashes/dots so usernames like "cool_fuck_99" are caught
  const spaced = leet
    .replace(/[_\-.]+/g, " ")
    .replace(/(.)\1{2,}/g, "$1$1")
    .replace(/\s+/g, " ")
    .trim();

  const compact = spaced.replace(/[^a-z]/g, "");
  return { spaced, compact };
}

function containsOffensiveLanguage(input: string): boolean {
  if (!input) return false;
  const { spaced, compact } = normalizeForModeration(input);
  if (!spaced && !compact) return false;

  for (const re of BLOCKED_SLUR_PATTERNS) {
    if (re.test(spaced)) return true;
  }
  for (const re of BLOCKED_PROFANITY_PATTERNS) {
    if (re.test(spaced)) return true;
  }
  for (const re of COMPACT_SLUR_PATTERNS) {
    if (re.test(compact)) return true;
  }
  return false;
}

function validateUsername(username: string): string | null {
  if (!USERNAME_FORMAT_RE.test(username)) {
    return "Username must be 3-32 characters (letters, numbers, _ or -).";
  }
  if (/^[_-]+$/.test(username)) {
    return "Username must include at least one letter or number.";
  }
  if (containsOffensiveLanguage(username)) {
    return "Username contains prohibited or offensive language.";
  }
  return null;
}

function validateNotes(notes: string): string | null {
  if (notes.length > 500) {
    return "Notes must be 500 characters or fewer.";
  }
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(notes)) {
    return "Notes contain invalid control characters.";
  }
  if (containsOffensiveLanguage(notes)) {
    return "Notes contain prohibited or offensive language. Please keep descriptions respectful.";
  }
  return null;
}

function validatePostTags(tags: string[]): string | null {
  if (tags.length > 10) {
    return "A maximum of 10 tags is allowed.";
  }
  for (const tag of tags) {
    if (tag.length > 32) {
      return "Each tag must be 32 characters or fewer.";
    }
    if (/[\x00-\x1F\x7F]/.test(tag)) {
      return "Tags contain invalid control characters.";
    }
    if (containsOffensiveLanguage(tag)) {
      return "Tags contain prohibited or offensive language.";
    }
  }
  return null;
}

function validatePostTitle(title: string): string | null {
  if (title.length > 120) {
    return "Title must be 120 characters or fewer.";
  }
  if (/[\x00-\x1F\x7F]/.test(title)) {
    return "Title contains invalid control characters.";
  }
  if (containsOffensiveLanguage(title)) {
    return "Title contains prohibited or offensive language.";
  }
  return null;
}

function validateReportDetails(details: string): string | null {
  if (details.length > 500) {
    return "Report details must be 500 characters or fewer.";
  }
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(details)) {
    return "Report details contain invalid control characters.";
  }
  if (containsOffensiveLanguage(details)) {
    return "Report details contain prohibited or offensive language.";
  }
  return null;
}

function formatPost(row: PostRow) {
  let parsedTags: string[] = [];
  try {
    const t = JSON.parse(row.tags);
    if (Array.isArray(t)) parsedTags = t;
  } catch {
    parsedTags = [];
  }
  return {
    id: row.id,
    user_id: row.user_id,
    username: row.username ?? null,
    build_id: row.build_id,
    url: row.url,
    title: row.title,
    author_name: row.author_name,
    image_url: row.image_url,
    tags: parsedTags,
    notes: row.notes,
    status: row.status,
    like_count: row.like_count,
    liked_by_me: Boolean(row.liked_by_me),
    favorite_count: Number(row.favorite_count ?? 0),
    favorited_by_me: Boolean(row.favorited_by_me),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// --- Auth Handlers ---

async function handleRegister(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody<{ username?: unknown; password?: unknown; email?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  const rawEmail = body.email != null ? String(body.email).trim() : "";
  const email = rawEmail ? normalizeEmail(rawEmail) : null;

  const usernameError = validateUsername(username);
  if (usernameError) {
    return errorResponse(usernameError, 400);
  }
  if (password.length < 8 || password.length > 128) {
    return errorResponse("Password must be 8-128 characters.", 400);
  }
  if (rawEmail && !email) {
    return errorResponse("Please enter a valid email address or leave it blank.", 400);
  }

  const passwordHash = await hashPassword(password);

  try {
    const inserted = await env.DB.prepare(
      `INSERT INTO users (username, password_hash, email, email_verified, role)
       VALUES (?, ?, ?, 0, 'user')
       RETURNING id, username, password_hash, email, email_verified, role, is_banned, banned_at, ban_expires_at, ban_reason, created_at`
    )
      .bind(username, passwordHash, email)
      .first<UserRow>();

    if (!inserted) return errorResponse("Failed to create user.", 500);

    const token = await createSession(inserted.id, env);
    return jsonResponse(
      {
        user: toSelfUser(inserted),
        email_configured: isEmailDeliveryConfigured(env),
        unread_notifications: 0,
      },
      201,
      {
        "Set-Cookie": buildSessionCookie(token, SESSION_TTL_SECONDS),
        ...PRIVATE_NO_STORE_HEADERS,
      }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE") && msg.includes("email")) {
      return errorResponse("That email is already linked to another account.", 409);
    }
    if (msg.includes("UNIQUE")) {
      return errorResponse("Username is already taken.", 409);
    }
    return errorResponse("Registration failed.", 500);
  }
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody<{ username?: unknown; password?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  if (!username || !password) {
    return errorResponse("Username and password are required.", 400);
  }

  const user = await env.DB.prepare(
    `SELECT id, username, password_hash, email, email_verified, role, is_banned, banned_at, ban_expires_at, ban_reason, created_at
     FROM users
     WHERE username = ?`
  )
    .bind(username)
    .first<UserRow>();

  if (!user) return errorResponse("Invalid username or password.", 401);

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) return errorResponse("Invalid username or password.", 401);

  const now = Math.floor(Date.now() / 1000);
  if (user.is_banned === 1) {
    if (user.ban_expires_at !== null && user.ban_expires_at <= now) {
      await liftExpiredBan(env.DB, user.id);
      user.is_banned = 0;
      user.banned_at = null;
      user.ban_expires_at = null;
      user.ban_reason = "";
    } else {
      return jsonResponse(buildBannedUserPayload(user.ban_reason, user.ban_expires_at), 403, PRIVATE_NO_STORE_HEADERS);
    }
  }

  const [token, unreadNotifications] = await Promise.all([
    createSession(user.id, env),
    getUnreadNotificationCount(env.DB, user.id),
  ]);
  return jsonResponse(
    {
      user: toSelfUser(user),
      email_configured: isEmailDeliveryConfigured(env),
      unread_notifications: unreadNotifications,
    },
    200,
    {
      "Set-Cookie": buildSessionCookie(token, SESSION_TTL_SECONDS),
      ...PRIVATE_NO_STORE_HEADERS,
    }
  );
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
  }
  return jsonResponse(
    { ok: true },
    200,
    {
      "Set-Cookie": buildSessionCookie("", 0),
      ...PRIVATE_NO_STORE_HEADERS,
    }
  );
}

async function handleMe(request: Request, env: Env): Promise<Response> {
  const auth = await getAuthenticatedUserWithMeta(request, env, true);
  if (!auth) {
    return jsonResponse(
      { user: null, email_configured: isEmailDeliveryConfigured(env), unread_notifications: 0 },
      401,
      PRIVATE_NO_STORE_HEADERS
    );
  }
  return jsonResponse(
    {
      user: toSelfUser(auth.user),
      email_configured: isEmailDeliveryConfigured(env),
      unread_notifications: auth.unreadNotifications,
    },
    200,
    PRIVATE_NO_STORE_HEADERS
  );
}

async function handleRequestEmailCode(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const body = await readJsonBody<{ email?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const email = normalizeEmail(body.email);
  if (!email) {
    return errorResponse("Please enter a valid email address.", 400);
  }

  const existingOwner = await env.DB.prepare(
    "SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1"
  )
    .bind(email, user.id)
    .first<{ id: number }>();
  if (existingOwner) {
    return errorResponse("That email is already linked to another account.", 409);
  }

  const now = Math.floor(Date.now() / 1000);
  const recent = await env.DB.prepare(
    `SELECT created_at FROM verification_codes
     WHERE user_id = ? AND purpose = 'email_verify'
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first<{ created_at: number }>();
  if (recent && now - recent.created_at < VERIFICATION_CODE_RESEND_COOLDOWN_SECONDS) {
    const wait = VERIFICATION_CODE_RESEND_COOLDOWN_SECONDS - (now - recent.created_at);
    return errorResponse(`Please wait ${wait}s before requesting another code.`, 429);
  }

  const code = generateVerificationCode();
  const codeHash = await hashVerificationCode(code, user.id, "email_verify", email);
  const expiresAt = now + VERIFICATION_CODE_TTL_SECONDS;

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE verification_codes SET used_at = ? WHERE user_id = ? AND purpose = 'email_verify' AND used_at IS NULL"
    ).bind(now, user.id),
    env.DB.prepare(
      `INSERT INTO verification_codes (user_id, purpose, target_email, code_hash, expires_at)
       VALUES (?, 'email_verify', ?, ?, ?)`
    ).bind(user.id, email, codeHash, expiresAt),
  ]);

  const appName = (env.APP_NAME || "Static Build Hub").trim();
  const sent = await sendTransactionalEmail(env, {
    to: email,
    subject: `${appName} — Verify your recovery email`,
    text: `Hi @${user.username},\n\nYour 4-character verification code is:\n\n${code}\n\nThis code expires in 15 minutes. If you didn't request this, you can safely ignore this email.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0e171e;color:#eaf2f7;border-radius:12px;">
        <h2 style="margin:0 0 12px;color:#61fda9;">${escapeHtml(appName)}</h2>
        <p style="margin:0 0 12px;">Hi <strong>@${escapeHtml(user.username)}</strong>,</p>
        <p style="margin:0 0 16px;">Enter this 4-character code to verify your recovery email:</p>
        <div style="font-size:28px;font-weight:800;letter-spacing:0.3em;text-align:center;padding:14px;background:#16222d;border:1px solid #36d794;border-radius:8px;color:#fff;margin-bottom:16px;">${escapeHtml(code)}</div>
        <p style="margin:0;font-size:13px;color:#8fa5b5;">This code expires in 15 minutes. If you didn't request this, you can ignore this email.</p>
      </div>
    `,
  });

  if (!sent.ok) {
    return jsonResponse(
      { error: sent.error, email_configured: !sent.notConfigured },
      sent.notConfigured ? 503 : 502
    );
  }

  return jsonResponse({
    ok: true,
    email,
    expires_in: VERIFICATION_CODE_TTL_SECONDS,
    message: `A 4-character verification code was sent to ${email}.`,
  });
}

async function handleVerifyEmailCode(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const body = await readJsonBody<{ email?: unknown; code?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const email = normalizeEmail(body.email);
  const code = normalizeVerificationCode(body.code);
  if (!email) return errorResponse("Please enter a valid email address.", 400);
  if (!code) return errorResponse("Enter the 4-character code (letters and numbers).", 400);

  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `SELECT id, code_hash, attempts, expires_at
     FROM verification_codes
     WHERE user_id = ? AND purpose = 'email_verify' AND target_email = ? AND used_at IS NULL
     ORDER BY created_at DESC, id DESC
     LIMIT 1`
  )
    .bind(user.id, email)
    .first<{ id: number; code_hash: string; attempts: number; expires_at: number }>();

  if (!row || row.expires_at <= now) {
    return errorResponse("Verification code is invalid or expired. Request a new code.", 400);
  }
  if (row.attempts >= VERIFICATION_CODE_MAX_ATTEMPTS) {
    return errorResponse("Too many incorrect attempts. Please request a new code.", 429);
  }

  const candidateHash = await hashVerificationCode(code, user.id, "email_verify", email);
  const candidateBytes = fromHex(candidateHash);
  const storedBytes = fromHex(row.code_hash);
  const matches = Boolean(candidateBytes && storedBytes && timingSafeEqual(candidateBytes, storedBytes));

  if (!matches) {
    const nextAttempts = row.attempts + 1;
    if (nextAttempts >= VERIFICATION_CODE_MAX_ATTEMPTS) {
      await env.DB.prepare(
        "UPDATE verification_codes SET attempts = ?, used_at = ? WHERE id = ?"
      )
        .bind(nextAttempts, now, row.id)
        .run();
      return errorResponse("Too many incorrect attempts. Please request a new code.", 429);
    }
    await env.DB.prepare("UPDATE verification_codes SET attempts = ? WHERE id = ?")
      .bind(nextAttempts, row.id)
      .run();
    return errorResponse("Incorrect code. Please double-check and try again.", 400);
  }

  try {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE verification_codes SET used_at = ? WHERE user_id = ? AND purpose = 'email_verify' AND used_at IS NULL"
      ).bind(now, user.id),
      env.DB.prepare(
        "UPDATE users SET email = ?, email_verified = 1 WHERE id = ?"
      ).bind(email, user.id),
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE")) {
      return errorResponse("That email is already linked to another account.", 409);
    }
    return errorResponse("Could not save verified email.", 500);
  }

  const updated = await env.DB.prepare(
    `SELECT id, username, password_hash, email, email_verified, role, is_banned, banned_at, created_at
     FROM users WHERE id = ?`
  )
    .bind(user.id)
    .first<UserRow>();

  return jsonResponse({
    ok: true,
    user: updated ? toSelfUser(updated) : { ...toSelfUser(user), email, email_verified: true },
    message: "Recovery email verified and saved.",
  });
}

async function handleRemoveEmail(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  await env.DB.batch([
    env.DB.prepare("UPDATE users SET email = NULL, email_verified = 0 WHERE id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM verification_codes WHERE user_id = ?").bind(user.id),
  ]);

  const updated = await env.DB.prepare(
    `SELECT id, username, password_hash, email, email_verified, role, is_banned, banned_at, created_at
     FROM users WHERE id = ?`
  )
    .bind(user.id)
    .first<UserRow>();

  return jsonResponse({
    ok: true,
    user: updated ? toSelfUser(updated) : { ...toSelfUser(user), email: null, email_verified: false },
    message: "Recovery email removed.",
  });
}

async function handleForgotPassword(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody<{ email?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const email = normalizeEmail(body.email);
  if (!email) {
    return errorResponse("Please enter a valid email address.", 400);
  }

  if (!isEmailDeliveryConfigured(env)) {
    return jsonResponse(
      {
        error: "Email sending is not configured yet. Set GMAIL_RELAY_URL and GMAIL_RELAY_SECRET.",
        email_configured: false,
      },
      503
    );
  }

  const genericOk = () =>
    jsonResponse({
      ok: true,
      expires_in: VERIFICATION_CODE_TTL_SECONDS,
      message: "If an account is linked to that email, we sent your username and a 4-character reset code.",
    });

  const user = await env.DB.prepare(
    `SELECT id, username, email, email_verified, is_banned, ban_expires_at
     FROM users
     WHERE email = ?
     LIMIT 1`
  )
    .bind(email)
    .first<{ id: number; username: string; email: string; email_verified: number; is_banned: number; ban_expires_at: number | null }>();

  const now = Math.floor(Date.now() / 1000);
  const activeBan = user && user.is_banned === 1 && (user.ban_expires_at === null || user.ban_expires_at > now);
  if (!user || activeBan) {
    return genericOk();
  }
  const recent = await env.DB.prepare(
    `SELECT created_at FROM verification_codes
     WHERE user_id = ? AND purpose = 'password_reset'
     ORDER BY created_at DESC LIMIT 1`
  )
    .bind(user.id)
    .first<{ created_at: number }>();
  if (recent && now - recent.created_at < VERIFICATION_CODE_RESEND_COOLDOWN_SECONDS) {
    const wait = VERIFICATION_CODE_RESEND_COOLDOWN_SECONDS - (now - recent.created_at);
    return errorResponse(`Please wait ${wait}s before requesting another reset code.`, 429);
  }

  const code = generateVerificationCode();
  const codeHash = await hashVerificationCode(code, user.id, "password_reset", email);
  const expiresAt = now + VERIFICATION_CODE_TTL_SECONDS;

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE verification_codes SET used_at = ? WHERE user_id = ? AND purpose = 'password_reset' AND used_at IS NULL"
    ).bind(now, user.id),
    env.DB.prepare(
      `INSERT INTO verification_codes (user_id, purpose, target_email, code_hash, expires_at)
       VALUES (?, 'password_reset', ?, ?, ?)`
    ).bind(user.id, email, codeHash, expiresAt),
  ]);

  const appName = (env.APP_NAME || "Static Build Hub").trim();
  const sent = await sendTransactionalEmail(env, {
    to: email,
    subject: `${appName} — Account recovery code`,
    text: `Hi @${user.username},\n\nYour username is: ${user.username}\n\nYour 4-character password reset code is:\n\n${code}\n\nThis code expires in 15 minutes. If you didn't request a reset, you can safely ignore this email.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0e171e;color:#eaf2f7;border-radius:12px;">
        <h2 style="margin:0 0 12px;color:#61fda9;">${escapeHtml(appName)}</h2>
        <p style="margin:0 0 12px;">We received a recovery request for your account.</p>
        <p style="margin:0 0 16px;">Your username is: <strong style="color:#fff;">@${escapeHtml(user.username)}</strong></p>
        <p style="margin:0 0 10px;">Your 4-character password reset code:</p>
        <div style="font-size:28px;font-weight:800;letter-spacing:0.3em;text-align:center;padding:14px;background:#16222d;border:1px solid #36d794;border-radius:8px;color:#fff;margin-bottom:16px;">${escapeHtml(code)}</div>
        <p style="margin:0;font-size:13px;color:#8fa5b5;">This code expires in 15 minutes. If you didn't request this, you can safely ignore this email.</p>
      </div>
    `,
  });

  if (!sent.ok) {
    return jsonResponse(
      { error: sent.error, email_configured: !sent.notConfigured },
      sent.notConfigured ? 503 : 502
    );
  }

  return genericOk();
}

async function handleResetPassword(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody<{ email?: unknown; code?: unknown; new_password?: unknown; password?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const email = normalizeEmail(body.email);
  const code = normalizeVerificationCode(body.code);
  const newPassword = String(body.new_password ?? body.password ?? "");

  if (!email) return errorResponse("Please enter a valid email address.", 400);
  if (!code) return errorResponse("Enter the 4-character reset code.", 400);
  if (newPassword.length < 8 || newPassword.length > 128) {
    return errorResponse("New password must be 8-128 characters.", 400);
  }

  const user = await env.DB.prepare(
    "SELECT id, username, is_banned, ban_expires_at FROM users WHERE email = ? LIMIT 1"
  )
    .bind(email)
    .first<{ id: number; username: string; is_banned: number; ban_expires_at: number | null }>();

  const now = Math.floor(Date.now() / 1000);
  const activeBan = user && user.is_banned === 1 && (user.ban_expires_at === null || user.ban_expires_at > now);
  if (!user || activeBan) {
    return errorResponse("Invalid or expired reset code.", 400);
  }
  const row = await env.DB.prepare(
    `SELECT id, code_hash, attempts, expires_at
     FROM verification_codes
     WHERE user_id = ? AND purpose = 'password_reset' AND target_email = ? AND used_at IS NULL
     ORDER BY created_at DESC, id DESC
     LIMIT 1`
  )
    .bind(user.id, email)
    .first<{ id: number; code_hash: string; attempts: number; expires_at: number }>();

  if (!row || row.expires_at <= now) {
    return errorResponse("Reset code is invalid or expired. Request a new code.", 400);
  }
  if (row.attempts >= VERIFICATION_CODE_MAX_ATTEMPTS) {
    return errorResponse("Too many incorrect attempts. Please request a new reset code.", 429);
  }

  const candidateHash = await hashVerificationCode(code, user.id, "password_reset", email);
  const candidateBytes = fromHex(candidateHash);
  const storedBytes = fromHex(row.code_hash);
  const matches = Boolean(candidateBytes && storedBytes && timingSafeEqual(candidateBytes, storedBytes));

  if (!matches) {
    const nextAttempts = row.attempts + 1;
    if (nextAttempts >= VERIFICATION_CODE_MAX_ATTEMPTS) {
      await env.DB.prepare(
        "UPDATE verification_codes SET attempts = ?, used_at = ? WHERE id = ?"
      )
        .bind(nextAttempts, now, row.id)
        .run();
      return errorResponse("Too many incorrect attempts. Please request a new reset code.", 429);
    }
    await env.DB.prepare("UPDATE verification_codes SET attempts = ? WHERE id = ?")
      .bind(nextAttempts, row.id)
      .run();
    return errorResponse("Incorrect reset code. Please double-check and try again.", 400);
  }

  const newHash = await hashPassword(newPassword);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ?").bind(newHash, user.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    env.DB.prepare(
      "UPDATE verification_codes SET used_at = ? WHERE user_id = ? AND purpose = 'password_reset' AND used_at IS NULL"
    ).bind(now, user.id),
  ]);

  return jsonResponse({
    ok: true,
    username: user.username,
    message: `Password reset for @${user.username}. You can now sign in with your new password.`,
  });
}

// --- Public User Profile Handler ---

async function handleGetUserProfile(request: Request, env: Env, rawUsername: string): Promise<Response> {
  let username = rawUsername;
  try {
    username = decodeURIComponent(rawUsername);
  } catch {
    // keep raw
  }
  username = username.trim().replace(/^@/, "");
  if (!username || username.length > 64) {
    return errorResponse("Invalid username.", 400);
  }

  const user = await env.DB.prepare(
    `SELECT id, username, role, is_banned, created_at
     FROM users
     WHERE username = ? COLLATE NOCASE
     LIMIT 1`
  )
    .bind(username)
    .first<PublicUser>();

  if (!user) {
    return errorResponse("User not found.", 404);
  }

  const currentUser = await getAuthenticatedUser(request, env);
  const isSelf = currentUser !== null && currentUser.id === user.id;
  const statusCondition = isSelf ? "status != 'removed'" : "status = 'active'";

  const statsRow = await env.DB.prepare(
    `SELECT COUNT(*) AS post_count, COALESCE(SUM(like_count), 0) AS total_likes
     FROM posts
     WHERE user_id = ? AND ${statusCondition}`
  )
    .bind(user.id)
    .first<{ post_count: number; total_likes: number }>();

  return jsonResponse({
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      is_banned: user.is_banned,
      created_at: user.created_at,
    },
    stats: {
      post_count: Number(statsRow?.post_count ?? 0),
      total_likes: Number(statsRow?.total_likes ?? 0),
    },
    is_self: isSelf,
  });
}

// --- Posts Handlers ---

async function handleListPosts(request: Request, env: Env, url: URL): Promise<Response> {
  const sortParam = (url.searchParams.get("sort") || "new").toLowerCase();
  if (!["new", "popular", "random"].includes(sortParam)) {
    return errorResponse("Invalid sort parameter. Use new, popular, or random.", 400);
  }

  const userIdParam = url.searchParams.get("user_id");
  let filterUserId: number | null = null;
  if (userIdParam !== null && userIdParam !== "") {
    const parsedUserId = Number(userIdParam);
    if (!Number.isInteger(parsedUserId) || parsedUserId <= 0) {
      return errorResponse("Invalid user_id parameter.", 400);
    }
    filterUserId = parsedUserId;
  }

  const posterParamRaw = (url.searchParams.get("poster") || "").trim().replace(/^@/, "");
  const filterPoster = posterParamRaw ? posterParamRaw.slice(0, 64) : "";

  const searchParamRaw = (url.searchParams.get("q") || "").trim();
  const filterSearch = searchParamRaw ? searchParamRaw.slice(0, 120) : "";
  const filterSearchNoAt = filterSearch.replace(/^@/, "");

  // Enforce exactly 20 builds per page on the main feed
  const isMainFeed = filterUserId === null;
  const pageParamRaw = url.searchParams.get("page");
  const offsetParamRaw = url.searchParams.get("offset");
  const limitRaw = Number(url.searchParams.get("limit") ?? FEED_PAGE_SIZE);
  const limit = isMainFeed
    ? FEED_PAGE_SIZE
    : Number.isFinite(limitRaw)
      ? Math.min(100, Math.max(1, Math.trunc(limitRaw)))
      : FEED_PAGE_SIZE;

  let page = 1;
  let offset = 0;
  if (pageParamRaw !== null && pageParamRaw !== "") {
    const parsedPage = Number(pageParamRaw);
    if (Number.isFinite(parsedPage) && parsedPage >= 1) {
      page = Math.trunc(parsedPage);
    }
    offset = (page - 1) * limit;
  } else if (offsetParamRaw !== null && offsetParamRaw !== "") {
    const parsedOffset = Number(offsetParamRaw);
    if (Number.isFinite(parsedOffset) && parsedOffset >= 0) {
      offset = Math.trunc(parsedOffset);
    }
    page = Math.floor(offset / limit) + 1;
  }

  const currentUser = await getAuthenticatedUser(request, env);
  const viewerId = currentUser ? currentUser.id : -1;
  const isViewingOwnPosts = filterUserId !== null && currentUser !== null && filterUserId === currentUser.id;
  const qualifiedStatusCondition = isViewingOwnPosts ? "p.status != 'removed'" : "p.status = 'active'";

  const whereParts: string[] = [qualifiedStatusCondition];
  const whereBinds: Array<string | number> = [];

  if (filterUserId !== null) {
    whereParts.push("p.user_id = ?");
    whereBinds.push(filterUserId);
  }
  if (filterPoster) {
    whereParts.push("u.username = ? COLLATE NOCASE");
    whereBinds.push(filterPoster);
  }
  if (filterSearch) {
    const likePattern = `%${filterSearch}%`;
    const posterPattern = `%${filterSearchNoAt || filterSearch}%`;
    whereParts.push(
      "(p.title LIKE ? COLLATE NOCASE OR p.author_name LIKE ? COLLATE NOCASE OR u.username LIKE ? COLLATE NOCASE OR p.url LIKE ? COLLATE NOCASE OR p.notes LIKE ? COLLATE NOCASE OR p.tags LIKE ? COLLATE NOCASE)"
    );
    whereBinds.push(likePattern, likePattern, posterPattern, likePattern, likePattern, likePattern);
  }

  const whereClause = whereParts.join(" AND ");

  if (sortParam === "random") {
    const bounds = await env.DB.prepare(
      `SELECT COUNT(*) AS total, MIN(p.id) AS min_id, MAX(p.id) AS max_id
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE ${whereClause}`
    )
      .bind(...whereBinds)
      .first<{ total: number; min_id: number | null; max_id: number | null }>();
    const total = bounds?.total ?? 0;

    if (!bounds || total === 0 || bounds.min_id === null || bounds.max_id === null) {
      return jsonResponse(
        {
          posts: [],
          sort: "random",
          page: 1,
          limit,
          offset: 0,
          total: 0,
          total_pages: 1,
          has_more: false,
        },
        200,
        NO_STORE_HEADERS
      );
    }

    const pivot = randomIntInclusive(bounds.min_id, bounds.max_id);
    const firstBatch = await env.DB.prepare(
      `SELECT ${P_POST_COLUMNS}, u.username,
              EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me,
              EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited_by_me
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE ${whereClause} AND p.id >= ?
       ORDER BY p.id ASC
       LIMIT ?`
    )
      .bind(viewerId, viewerId, ...whereBinds, pivot, limit)
      .all<PostRow>();

    let rows = firstBatch.results ?? [];
    if (rows.length < limit) {
      const remaining = limit - rows.length;
      const wrapBatch = await env.DB.prepare(
        `SELECT ${P_POST_COLUMNS}, u.username,
                EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me,
                EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited_by_me
         FROM posts p
         JOIN users u ON u.id = p.user_id
         WHERE ${whereClause} AND p.id < ?
         ORDER BY p.id ASC
         LIMIT ?`
      )
        .bind(viewerId, viewerId, ...whereBinds, pivot, remaining)
        .all<PostRow>();
      rows = rows.concat(wrapBatch.results ?? []);
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return jsonResponse(
      {
        posts: shuffleArray(rows).map(formatPost),
        sort: "random",
        page: 1,
        limit,
        offset: 0,
        total,
        total_pages: totalPages,
        has_more: total > limit,
      },
      200,
      NO_STORE_HEADERS
    );
  }

  const orderBy =
    sortParam === "popular"
      ? "p.like_count DESC, p.created_at DESC"
      : "p.created_at DESC, p.id DESC";

  const countRow = await env.DB.prepare(
    `SELECT COUNT(*) AS total
     FROM posts p
     JOIN users u ON u.id = p.user_id
     WHERE ${whereClause}`
  )
    .bind(...whereBinds)
    .first<{ total: number }>();
  const total = countRow?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safeOffset = Math.min(offset, Math.max(0, (totalPages - 1) * limit));
  const safePage = Math.floor(safeOffset / limit) + 1;

  const result = await env.DB.prepare(
    `SELECT ${P_POST_COLUMNS}, u.username,
            EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me,
            EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited_by_me
     FROM posts p
     JOIN users u ON u.id = p.user_id
     WHERE ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`
  )
    .bind(viewerId, viewerId, ...whereBinds, limit, safeOffset)
    .all<PostRow>();

  // Intentionally uncached: responses embed per-user flags (liked_by_me, favorited_by_me,
  // own quarantined posts), build_cache holds scrape metadata only (not moderated feed rows),
  // and this query does not yet filter banned users/build authors/restricted_links.
  return jsonResponse(
    {
      posts: (result.results ?? []).map(formatPost),
      sort: sortParam,
      page: safePage,
      limit,
      offset: safeOffset,
      total,
      total_pages: totalPages,
      has_more: safePage < totalPages,
    },
    200,
    NO_STORE_HEADERS
  );
}

async function handleGetPost(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const currentUser = await getAuthenticatedUser(request, env);
  const viewerId = currentUser ? currentUser.id : -1;

  const row = await env.DB.prepare(
    `SELECT ${P_POST_COLUMNS}, u.username,
            EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me,
            EXISTS(SELECT 1 FROM post_favorites pf WHERE pf.post_id = p.id AND pf.user_id = ?) AS favorited_by_me
     FROM posts p
     JOIN users u ON u.id = p.user_id
     WHERE p.id = ?`
  )
    .bind(viewerId, viewerId, postId)
    .first<PostRow>();

  if (!row) {
    return errorResponse("Post not found.", 404);
  }

  const isAdmin = currentUser?.role === "admin";
  const isOwner = currentUser !== null && row.user_id === currentUser.id;
  if (row.status === "removed" && !isAdmin) {
    return errorResponse("Post not found.", 404);
  }
  if (row.status === "quarantined" && !isAdmin && !isOwner) {
    return errorResponse("Post not found.", 404);
  }

  return jsonResponse({ post: formatPost(row) }, 200, NO_STORE_HEADERS);
}

async function handleScrape(request: Request, env: Env, url: URL): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const rawUrl = url.searchParams.get("url") ?? "";
  const parsedUrl = parseStrictBuildUrl(rawUrl);
  if (!parsedUrl) {
    return errorResponse("Invalid build URL. Expected https://www.staticshiftracing.com/b/<buildId>/", 400);
  }

  if (await isLinkRestricted(env.DB, parsedUrl.buildId)) {
    return restrictedLinkResponse();
  }

  const forceRefresh = url.searchParams.get("refresh") === "1";
  if (forceRefresh && user.role !== "admin") {
    const owned = await env.DB.prepare(
      "SELECT 1 AS ok FROM posts WHERE build_id = ? AND user_id = ? LIMIT 1"
    )
      .bind(parsedUrl.buildId, user.id)
      .first<{ ok: number }>();
    if (!owned) {
      return errorResponse("Only the build owner or an admin can refresh build metadata.", 403);
    }
  }

  const result = await getOrFetchBuildMetadata(env, parsedUrl, forceRefresh);
  if (!result.ok) {
    return errorResponse(result.error, result.status);
  }

  const bannedAuthor = await isBuildAuthorBanned(env.DB, result.meta.author);
  if (bannedAuthor) {
    return bannedAuthorResponse(bannedAuthor);
  }

  return jsonResponse({
    buildId: result.meta.buildId,
    url: parsedUrl.url,
    title: result.meta.title,
    author: result.meta.author,
    imageUrl: result.meta.imageUrl,
    fetchedAt: result.meta.fetchedAt,
    cached: result.meta.cached,
  });
}

async function handleRefreshPost(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const existing = await env.DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE id = ? LIMIT 1`
  )
    .bind(postId)
    .first<PostRow>();
  if (!existing || existing.status === "removed") {
    return errorResponse("Post not found.", 404);
  }

  if (existing.user_id !== user.id && user.role !== "admin") {
    return errorResponse("You can only refresh your own builds.", 403);
  }

  const parsedUrl = parseStrictBuildUrl(existing.url) ?? {
    buildId: existing.build_id,
    url: `https://www.staticshiftracing.com/b/${existing.build_id}/`,
  };

  const result = await getOrFetchBuildMetadata(env, parsedUrl, true);
  if (!result.ok) {
    return errorResponse(result.error, result.status);
  }

  const updated = await env.DB.prepare(
    `UPDATE posts
     SET title = ?, author_name = ?, image_url = ?, updated_at = unixepoch()
     WHERE id = ?
     RETURNING ${POST_COLUMNS}`
  )
    .bind(result.meta.title, result.meta.author, result.meta.imageUrl, postId)
    .first<PostRow>();

  if (!updated) return errorResponse("Failed to update post.", 500);

  const ownerRow =
    updated.user_id === user.id
      ? { username: user.username }
      : await env.DB.prepare("SELECT username FROM users WHERE id = ?")
          .bind(updated.user_id)
          .first<{ username: string }>();

  const likeRow = await env.DB.prepare(
    "SELECT 1 AS liked FROM post_likes WHERE post_id = ? AND user_id = ?"
  )
    .bind(postId, user.id)
    .first<{ liked: number }>();

  return jsonResponse({
    post: formatPost({
      ...updated,
      username: ownerRow?.username,
      liked_by_me: likeRow ? 1 : 0,
    }),
    refreshed: true,
    fetchedAt: result.meta.fetchedAt,
  });
}

async function handleCreatePost(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const body = await readJsonBody<{
    url?: unknown;
    title?: unknown;
    author_name?: unknown;
    image_url?: unknown;
    tags?: unknown;
    notes?: unknown;
  }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const parsedUrl = parseStrictBuildUrl(String(body.url ?? ""));
  if (!parsedUrl) {
    return errorResponse("Only staticshiftracing.com/b/<id>/ URLs are allowed.", 400);
  }

  if (await isLinkRestricted(env.DB, parsedUrl.buildId)) {
    return restrictedLinkResponse();
  }

  if (!Array.isArray(body.tags)) {
    return errorResponse("Tags must be an array.", 400);
  }
  const sanitizedTags = sanitizeTags(body.tags);
  const tagsError = validatePostTags(sanitizedTags);
  if (tagsError) {
    return errorResponse(tagsError, 400);
  }
  if (!hasCarTag(sanitizedTags)) {
    return errorResponse("A Car category tag is required when submitting a build.", 400);
  }

  const notes = String(body.notes ?? "").trim().slice(0, 500);
  const notesError = validateNotes(notes);
  if (notesError) {
    return errorResponse(notesError, 400);
  }

  if (body.title !== undefined) {
    const rawTitleError = validatePostTitle(String(body.title ?? "").trim().slice(0, 120));
    if (rawTitleError) return errorResponse(rawTitleError, 400);
  }

  // Check if this normalized buildId already exists in posts before scraping
  const existingPost = await env.DB.prepare(
    "SELECT id, status, author_name FROM posts WHERE build_id = ? ORDER BY id DESC LIMIT 1"
  )
    .bind(parsedUrl.buildId)
    .first<{ id: number; status: string; author_name: string }>();

  if (existingPost && existingPost.status !== "removed") {
    return errorResponse("This build URL has already been posted.", 409);
  }
  if (existingPost) {
    const bannedExisting = await isBuildAuthorBanned(env.DB, existingPost.author_name);
    if (bannedExisting) {
      return bannedAuthorResponse(bannedExisting);
    }
  }

  // Check build_cache / posts for buildId BEFORE calling fetch() on staticshiftracing.com
  const metaResult = await getOrFetchBuildMetadata(env, parsedUrl, false);
  if (!metaResult.ok) {
    return errorResponse(metaResult.error, metaResult.status);
  }

  const meta = metaResult.meta;

  // Block submissions from banned scraped build authors
  const bannedAuthor = await isBuildAuthorBanned(env.DB, meta.author);
  if (bannedAuthor) {
    return bannedAuthorResponse(bannedAuthor);
  }

  const title = meta.title || String(body.title ?? "").trim().slice(0, 120) || "Shared Build";
  const authorName = meta.author || String(body.author_name ?? "").trim().slice(0, 80);
  const imageUrl = meta.imageUrl || sanitizeHttpUrl(body.image_url);
  const tags = JSON.stringify(sanitizedTags);

  try {
    const inserted = await env.DB.prepare(
      `INSERT INTO posts (user_id, build_id, url, title, author_name, image_url, tags, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING ${POST_COLUMNS}`
    )
      .bind(user.id, parsedUrl.buildId, parsedUrl.url, title, authorName, imageUrl, tags, notes)
      .first<PostRow>();

    if (!inserted) return errorResponse("Failed to create post.", 500);

    return jsonResponse(
      {
        post: formatPost({
          ...inserted,
          username: user.username,
          liked_by_me: 0,
        }),
        cached: meta.cached,
      },
      201
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE")) {
      return errorResponse("This build URL has already been posted.", 409);
    }
    return errorResponse("Failed to create post.", 500);
  }
}

async function handleUpdatePost(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const body = await readJsonBody<{
    title?: unknown;
    author_name?: unknown;
    image_url?: unknown;
    tags?: unknown;
    notes?: unknown;
    admin_note?: unknown;
  }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  if (body.title !== undefined) {
    const titleError = validatePostTitle(String(body.title ?? "").trim().slice(0, 120));
    if (titleError) return errorResponse(titleError, 400);
  }
  let sanitizedNextTags: string[] | null = null;
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags)) {
      return errorResponse("Tags must be an array.", 400);
    }
    sanitizedNextTags = sanitizeTags(body.tags);
    const tagsError = validatePostTags(sanitizedNextTags);
    if (tagsError) return errorResponse(tagsError, 400);
  }
  if (body.notes !== undefined) {
    const notesError = validateNotes(String(body.notes ?? "").trim().slice(0, 500));
    if (notesError) return errorResponse(notesError, 400);
  }

  const existing = await env.DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE id = ? LIMIT 1`
  )
    .bind(postId)
    .first<PostRow>();
  if (!existing || existing.status === "removed") {
    return errorResponse("Post not found.", 404);
  }

  if (existing.user_id !== user.id && user.role !== "admin") {
    return errorResponse("You can only edit your own builds.", 403);
  }

  const title =
    body.title !== undefined ? String(body.title ?? "").trim().slice(0, 120) : existing.title;
  const authorName =
    body.author_name !== undefined
      ? String(body.author_name ?? "").trim().slice(0, 80)
      : existing.author_name;
  const imageUrl =
    body.image_url !== undefined ? sanitizeHttpUrl(body.image_url) : existing.image_url;
  const tags = sanitizedNextTags !== null ? JSON.stringify(sanitizedNextTags) : existing.tags;
  const notes =
    body.notes !== undefined ? String(body.notes ?? "").trim().slice(0, 500) : existing.notes;

  const updated = await env.DB.prepare(
    `UPDATE posts
     SET title = ?, author_name = ?, image_url = ?, tags = ?, notes = ?, updated_at = unixepoch()
     WHERE id = ?
     RETURNING ${POST_COLUMNS}`
  )
    .bind(title, authorName, imageUrl, tags, notes, postId)
    .first<PostRow>();

  if (!updated) return errorResponse("Failed to update post.", 500);

  if (user.role === "admin" && existing.user_id !== user.id) {
    const adminNote = String(body.admin_note ?? "").trim().slice(0, 500);
    const notifMsg = adminNote
      ? `Your build "${updated.title || "Build"}" was edited by a moderator.\nNote: ${adminNote}`
      : `Your build "${updated.title || "Build"}" was edited by a moderator.`;
    await createNotificationStmt(env.DB, {
      userId: existing.user_id,
      type: "post_edited",
      title: "Build edited by moderator",
      message: notifMsg,
      postId,
    }).run();
  }

  const ownerRow =
    updated.user_id === user.id
      ? { username: user.username }
      : await env.DB.prepare("SELECT username FROM users WHERE id = ?")
          .bind(updated.user_id)
          .first<{ username: string }>();

  const likeRow = await env.DB.prepare(
    "SELECT 1 AS liked FROM post_likes WHERE post_id = ? AND user_id = ?"
  )
    .bind(postId, user.id)
    .first<{ liked: number }>();

  const favRow = await env.DB.prepare(
    "SELECT 1 AS favorited FROM post_favorites WHERE post_id = ? AND user_id = ?"
  )
    .bind(postId, user.id)
    .first<{ favorited: number }>();

  return jsonResponse({
    post: formatPost({
      ...updated,
      username: ownerRow?.username,
      liked_by_me: likeRow ? 1 : 0,
      favorited_by_me: favRow ? 1 : 0,
    }),
  });
}

async function handleDeletePost(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const existing = await env.DB.prepare(
    "SELECT id, user_id, build_id, url, title, status FROM posts WHERE id = ?"
  )
    .bind(postId)
    .first<{ id: number; user_id: number; build_id: string; url: string; title: string; status: string }>();
  if (!existing || existing.status === "removed") {
    return errorResponse("Post not found.", 404);
  }

  if (existing.user_id !== user.id && user.role !== "admin") {
    return errorResponse("You can only delete your own builds.", 403);
  }

  const reqUrl = new URL(request.url);
  let restrictLink = reqUrl.searchParams.get("restrict") === "1";
  let reason = String(reqUrl.searchParams.get("reason") ?? "").trim().slice(0, 500);
  if (request.headers.get("content-type")?.includes("application/json")) {
    const body = await readJsonBody<{ restrict_link?: unknown; reason?: unknown }>(request);
    if (body) {
      if (body.restrict_link) restrictLink = true;
      if (body.reason != null && String(body.reason).trim() !== "") {
        reason = String(body.reason).trim().slice(0, 500);
      }
    }
  }

  const shouldNotify = user.role === "admin" && existing.user_id !== user.id;
  const postLabel = existing.title || "Shared Build";
  const statements: D1PreparedStatement[] = [];

  if (restrictLink && user.role === "admin") {
    statements.push(
      env.DB.prepare(
        `INSERT INTO restricted_links (build_id, url, reason, restricted_by, created_at)
         VALUES (?, ?, ?, ?, unixepoch())
         ON CONFLICT(build_id) DO UPDATE SET
           url = excluded.url,
           reason = excluded.reason,
           restricted_by = excluded.restricted_by,
           created_at = unixepoch()`
      ).bind(existing.build_id, existing.url, reason || `Restricted when deleting post #${postId}`, user.id)
    );
  }

  statements.push(env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(postId));

  if (shouldNotify) {
    const baseMsg = restrictLink
      ? `Your build "${postLabel}" was removed by a moderator and its link has been restricted.`
      : `Your build "${postLabel}" was removed by a moderator.`;
    const fullMsg = reason ? `${baseMsg}\nNote: ${reason}` : baseMsg;
    statements.push(
      createNotificationStmt(env.DB, {
        userId: existing.user_id,
        type: "post_removed",
        title: restrictLink ? "Build removed & link restricted" : "Build removed by moderator",
        message: fullMsg,
        postId: null,
      })
    );
  }

  await env.DB.batch(statements);
  return jsonResponse({ ok: true, id: postId, restricted: Boolean(restrictLink && user.role === "admin") });
}

async function handleToggleLike(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  // Per-user burst cooldown + per-minute limit (per-isolate best-effort)
  const rlBurst = checkRateLimit(`like:user:${user.id}:post:${postId}`, 20, 60_000, 350);
  if (!rlBurst.allowed) return rlBurst.response;
  const rlUser = checkRateLimit(`like:user:${user.id}`, 30, 60_000);
  if (!rlUser.allowed) return rlUser.response;

  const parsedBody = await readOptionalJsonBody<{ active?: unknown }>(request);
  if (!parsedBody.ok) {
    return errorResponse("Invalid or oversized JSON body.", 400);
  }
  const hasExplicitState =
    parsedBody.data !== null && Object.prototype.hasOwnProperty.call(parsedBody.data, "active");
  if (hasExplicitState && typeof parsedBody.data!.active !== "boolean") {
    return errorResponse("Invalid active state. Expected boolean.", 400);
  }

  const post = await env.DB.prepare(
    "SELECT id, user_id, status, like_count FROM posts WHERE id = ? LIMIT 1"
  )
    .bind(postId)
    .first<{ id: number; user_id: number; status: string; like_count: number }>();

  if (!post || post.status !== "active") {
    return errorResponse("Post not found.", 404);
  }
  if (post.user_id === user.id) {
    return errorResponse("You cant like your own posts, silly! 🤪", 403);
  }

  const now = Math.floor(Date.now() / 1000);

  try {
    let shouldLike: boolean;
    if (hasExplicitState) {
      shouldLike = parsedBody.data!.active as boolean;
    } else {
      // Legacy toggle fallback when caller omits explicit { active }
      const existingLike = await env.DB.prepare(
        "SELECT 1 AS liked FROM post_likes WHERE user_id = ? AND post_id = ? LIMIT 1"
      )
        .bind(user.id, postId)
        .first<{ liked: number }>();
      shouldLike = !existingLike;
    }

    const statements = shouldLike
      ? [
          env.DB.prepare(
            `UPDATE posts
             SET like_count = like_count + 1,
                 updated_at = ?
             WHERE id = ? AND status = 'active' AND user_id != ?
               AND NOT EXISTS (SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?)
             RETURNING like_count`
          ).bind(now, postId, user.id, user.id, postId),
          env.DB.prepare(
            "INSERT OR IGNORE INTO post_likes (user_id, post_id) VALUES (?, ?)"
          ).bind(user.id, postId),
        ]
      : [
          env.DB.prepare(
            `UPDATE posts
             SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END,
                 updated_at = ?
             WHERE id = ? AND status = 'active' AND user_id != ?
               AND EXISTS (SELECT 1 FROM post_likes WHERE user_id = ? AND post_id = ?)
             RETURNING like_count`
          ).bind(now, postId, user.id, user.id, postId),
          env.DB.prepare(
            "DELETE FROM post_likes WHERE user_id = ? AND post_id = ?"
          ).bind(user.id, postId),
        ];

    const batchResults = await env.DB.batch(statements);
    const updatedRow = batchResults[0]?.results?.[0] as { like_count: number } | undefined;

    return jsonResponse({
      post_id: postId,
      liked: shouldLike,
      like_count: updatedRow ? updatedRow.like_count : Number(post.like_count ?? 0),
    });
  } catch (err) {
    console.error("handleToggleLike failed:", { postId, userId: user.id, error: err });
    return errorResponse("Failed to toggle like.", 500);
  }
}

async function handleToggleFavorite(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  // Per-user burst cooldown + per-minute limit (per-isolate best-effort)
  const rlBurst = checkRateLimit(`fav:user:${user.id}:post:${postId}`, 20, 60_000, 350);
  if (!rlBurst.allowed) return rlBurst.response;
  const rlUser = checkRateLimit(`fav:user:${user.id}`, 30, 60_000);
  if (!rlUser.allowed) return rlUser.response;

  const parsedBody = await readOptionalJsonBody<{ active?: unknown }>(request);
  if (!parsedBody.ok) {
    return errorResponse("Invalid or oversized JSON body.", 400);
  }
  const hasExplicitState =
    parsedBody.data !== null && Object.prototype.hasOwnProperty.call(parsedBody.data, "active");
  if (hasExplicitState && typeof parsedBody.data!.active !== "boolean") {
    return errorResponse("Invalid active state. Expected boolean.", 400);
  }

  const post = await env.DB.prepare(
    "SELECT id, status, favorite_count FROM posts WHERE id = ? LIMIT 1"
  )
    .bind(postId)
    .first<{ id: number; status: string; favorite_count: number }>();

  if (!post || post.status !== "active") {
    return errorResponse("Post not found.", 404);
  }

  const now = Math.floor(Date.now() / 1000);

  try {
    let shouldFavorite: boolean;
    if (hasExplicitState) {
      shouldFavorite = parsedBody.data!.active as boolean;
    } else {
      // Legacy toggle fallback when caller omits explicit { active }
      const existingFav = await env.DB.prepare(
        "SELECT 1 AS favorited FROM post_favorites WHERE user_id = ? AND post_id = ? LIMIT 1"
      )
        .bind(user.id, postId)
        .first<{ favorited: number }>();
      shouldFavorite = !existingFav;
    }

    const statements = shouldFavorite
      ? [
          env.DB.prepare(
            `UPDATE posts
             SET favorite_count = favorite_count + 1,
                 updated_at = ?
             WHERE id = ? AND status = 'active'
               AND NOT EXISTS (SELECT 1 FROM post_favorites WHERE user_id = ? AND post_id = ?)
             RETURNING favorite_count`
          ).bind(now, postId, user.id, postId),
          env.DB.prepare(
            "INSERT OR IGNORE INTO post_favorites (user_id, post_id) VALUES (?, ?)"
          ).bind(user.id, postId),
        ]
      : [
          env.DB.prepare(
            `UPDATE posts
             SET favorite_count = CASE WHEN favorite_count > 0 THEN favorite_count - 1 ELSE 0 END,
                 updated_at = ?
             WHERE id = ? AND status = 'active'
               AND EXISTS (SELECT 1 FROM post_favorites WHERE user_id = ? AND post_id = ?)
             RETURNING favorite_count`
          ).bind(now, postId, user.id, postId),
          env.DB.prepare(
            "DELETE FROM post_favorites WHERE user_id = ? AND post_id = ?"
          ).bind(user.id, postId),
        ];

    const batchResults = await env.DB.batch(statements);
    const updatedRow = batchResults[0]?.results?.[0] as { favorite_count: number } | undefined;

    return jsonResponse({
      post_id: postId,
      favorited: shouldFavorite,
      favorite_count: updatedRow ? updatedRow.favorite_count : Number(post.favorite_count ?? 0),
    });
  } catch (err) {
    console.error("handleToggleFavorite failed:", { postId, userId: user.id, error: err });
    return errorResponse("Failed to toggle favorite.", 500);
  }
}

async function handleGetPostFavorites(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const post = await env.DB.prepare("SELECT id, status, user_id, favorite_count FROM posts WHERE id = ?")
    .bind(postId)
    .first<{ id: number; status: string; user_id: number; favorite_count: number }>();

  if (!post || post.status === "removed") {
    return errorResponse("Post not found.", 404);
  }

  const currentUser = await getAuthenticatedUser(request, env);
  const isAdmin = currentUser?.role === "admin";
  const isOwner = currentUser !== null && post.user_id === currentUser.id;
  if (post.status === "quarantined" && !isAdmin && !isOwner) {
    return errorResponse("Post not found.", 404);
  }

  const rows = await env.DB.prepare(
    `SELECT u.id, u.username, pf.created_at AS favorited_at
     FROM post_favorites pf
     JOIN users u ON u.id = pf.user_id
     WHERE pf.post_id = ?
     ORDER BY pf.created_at DESC
     LIMIT 100`
  )
    .bind(postId)
    .all<{ id: number; username: string; favorited_at: number }>();

  const favorites = rows.results ?? [];
  return jsonResponse({
    post_id: postId,
    favorite_count: Math.max(Number(post.favorite_count ?? 0), favorites.length),
    favorites,
  });
}

// --- Reports Handler ---

async function handleCreateReport(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const rlReport = checkRateLimit(`report:user:${user.id}`, 6, 60_000, 2000);
  if (!rlReport.allowed) return rlReport.response;

  const body = await readJsonBody<{
    post_id?: unknown;
    postId?: unknown;
    reason?: unknown;
    details?: unknown;
  }>(request, 4096);
  if (!body) return errorResponse("Invalid or oversized JSON body.", 400);

  const postId = Number(body.post_id ?? body.postId);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post_id.", 400);
  }

  let reason = String(body.reason ?? "").trim().toLowerCase();
  if (reason === "nsfw livery") reason = "nsfw_livery";
  if (!VALID_REPORT_REASONS.has(reason)) {
    return errorResponse(
      "Invalid reason. Must be one of: spam, scam, malware, bad_link, nsfw_livery, other.",
      400
    );
  }

  const details = String(body.details ?? "").trim().slice(0, 500);
  const detailsError = validateReportDetails(details);
  if (detailsError) {
    return errorResponse(detailsError, 400);
  }

  const post = await env.DB.prepare("SELECT id, status FROM posts WHERE id = ? LIMIT 1")
    .bind(postId)
    .first<{ id: number; status: string }>();

  if (!post || post.status === "removed") {
    return errorResponse("Post not found.", 404);
  }

  // On legacy DBs whose CHECK constraint predates 'nsfw_livery', store 'other' + custom_reason
  const useLegacyFallback = reason === "nsfw_livery" && !reportsSupportsNsfwReason;
  const storedReason = useLegacyFallback ? "other" : reason;
  const storedCustomReason = useLegacyFallback ? reason : "";

  try {
    // Deduplicate repeat reports atomically without triggering constraint errors or extra SELECTs
    const insertRes = await env.DB.prepare(
      "INSERT OR IGNORE INTO reports (post_id, reporter_id, reason, custom_reason, details) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(postId, user.id, storedReason, storedCustomReason, details)
      .run();

    if (!insertRes.meta || insertRes.meta.changes === 0) {
      return errorResponse("You have already reported this post.", 409);
    }

    const updatedPost = await env.DB.prepare(
      `UPDATE posts
       SET report_count = report_count + 1,
           status = CASE
             WHEN status = 'active' AND report_count + 1 >= ?
             THEN 'quarantined'
             ELSE status
           END,
           updated_at = unixepoch()
       WHERE id = ?
       RETURNING id, status, report_count`
    )
      .bind(REPORT_QUARANTINE_THRESHOLD, postId)
      .first<{ id: number; status: string; report_count: number }>();

    return jsonResponse(
      {
        ok: true,
        post_id: postId,
        post_status: updatedPost?.status ?? post.status,
        report_count: updatedPost?.report_count ?? 1,
      },
      201
    );
  } catch (err) {
    console.error("handleCreateReport failed:", { postId, userId: user.id, error: err });
    return errorResponse("Failed to submit report.", 500);
  }
}

// --- Notification Handlers ---

function formatNotification(row: NotificationRow) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    message: row.message,
    post_id: row.post_id,
    ban_expires_at: row.ban_expires_at,
    is_read: row.is_read === 1,
    read_at: row.read_at,
    created_at: row.created_at,
  };
}

async function handleGetUnreadNotificationCount(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401, PRIVATE_NO_STORE_HEADERS);

  const unreadCount = await getUnreadNotificationCount(env.DB, user.id);
  return jsonResponse({ unread_count: unreadCount }, 200, PRIVATE_NO_STORE_HEADERS);
}

async function handleListNotifications(request: Request, env: Env, url: URL): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401, PRIVATE_NO_STORE_HEADERS);

  const limitRaw = Number(url.searchParams.get("limit") ?? NOTIFICATIONS_PAGE_SIZE);
  const limit = Number.isFinite(limitRaw)
    ? Math.min(50, Math.max(1, Math.trunc(limitRaw)))
    : NOTIFICATIONS_PAGE_SIZE;

  const beforeIdParam = url.searchParams.get("before_id");
  let beforeId: number | null = null;
  if (beforeIdParam !== null && beforeIdParam !== "") {
    const parsed = Number(beforeIdParam);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return errorResponse("Invalid before_id parameter.", 400, PRIVATE_NO_STORE_HEADERS);
    }
    beforeId = parsed;
  }

  const unreadOnly = url.searchParams.get("unread") === "1";
  const whereParts = ["user_id = ?"];
  const binds: Array<number> = [user.id];
  if (unreadOnly) {
    whereParts.push("is_read = 0");
  }
  if (beforeId !== null) {
    whereParts.push("id < ?");
    binds.push(beforeId);
  }

  const [listRes, countRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT id, user_id, type, title, message, post_id, ban_expires_at, is_read, read_at, created_at
       FROM notifications
       WHERE ${whereParts.join(" AND ")}
       ORDER BY id DESC
       LIMIT ?`
    ).bind(...binds, limit + 1),
    env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0"
    ).bind(user.id),
  ]);

  const rows = ((listRes?.results ?? []) as NotificationRow[]);
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const nextBeforeId = hasMore && pageRows.length > 0 ? pageRows[pageRows.length - 1].id : null;
  const unreadRow = (countRes?.results?.[0] ?? null) as { cnt: number } | null;

  return jsonResponse(
    {
      notifications: pageRows.map(formatNotification),
      unread_count: Number(unreadRow?.cnt ?? 0),
      has_more: hasMore,
      next_before_id: nextBeforeId,
    },
    200,
    PRIVATE_NO_STORE_HEADERS
  );
}

async function handleMarkNotificationRead(
  request: Request,
  env: Env,
  notifIdStr: string
): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401, PRIVATE_NO_STORE_HEADERS);

  const notifId = Number(notifIdStr);
  if (!Number.isInteger(notifId) || notifId <= 0) {
    return errorResponse("Invalid notification ID.", 400, PRIVATE_NO_STORE_HEADERS);
  }

  const [updateRes, countRes] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE notifications
       SET is_read = 1, read_at = unixepoch()
       WHERE id = ? AND user_id = ? AND is_read = 0`
    ).bind(notifId, user.id),
    env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0"
    ).bind(user.id),
  ]);

  const unreadRow = (countRes?.results?.[0] ?? null) as { cnt: number } | null;
  return jsonResponse(
    {
      ok: true,
      id: notifId,
      marked: Boolean(updateRes?.meta && updateRes.meta.changes > 0),
      unread_count: Number(unreadRow?.cnt ?? 0),
    },
    200,
    PRIVATE_NO_STORE_HEADERS
  );
}

async function handleMarkAllNotificationsRead(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401, PRIVATE_NO_STORE_HEADERS);

  const res = await env.DB.prepare(
    `UPDATE notifications
     SET is_read = 1, read_at = unixepoch()
     WHERE user_id = ? AND is_read = 0`
  )
    .bind(user.id)
    .run();

  return jsonResponse(
    {
      ok: true,
      updated: Number(res.meta?.changes ?? 0),
      unread_count: 0,
    },
    200,
    PRIVATE_NO_STORE_HEADERS
  );
}

// --- Admin Handlers ---

async function requireAdmin(request: Request, env: Env): Promise<{ admin: UserRow } | { response: Response }> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return { response: errorResponse("Authentication required.", 401) };
  if (user.role !== "admin") return { response: errorResponse("Admin access required.", 403) };
  return { admin: user };
}

async function handleAdminListReports(request: Request, env: Env, url: URL): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if ("response" in auth) return auth.response;

  const statusFilter = (url.searchParams.get("status") || "open").toLowerCase();
  if (!["open", "resolved", "dismissed", "all"].includes(statusFilter)) {
    return errorResponse("Invalid status filter. Use open, resolved, dismissed, or all.", 400);
  }

  const limitRaw = Number(url.searchParams.get("limit") ?? 50);
  const offsetRaw = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.trunc(limitRaw))) : 50;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.trunc(offsetRaw)) : 0;

  const now = Math.floor(Date.now() / 1000);
  const whereClause = statusFilter === "all" ? "" : "WHERE r.status = ?";
  const query = `
    SELECT r.id, r.post_id, r.reporter_id,
           CASE WHEN r.custom_reason != '' THEN r.custom_reason ELSE r.reason END AS reason,
           r.details, r.status, r.created_at,
           reporter.username AS reporter_username,
           p.url AS post_url, p.title AS post_title, p.author_name AS post_author_name,
           p.image_url AS post_image_url, p.tags AS post_tags, p.notes AS post_notes,
           p.like_count AS post_like_count, p.created_at AS post_created_at,
           p.status AS post_status, p.report_count AS post_report_count,
           p.user_id AS post_author_id,
           author.username AS post_author_username,
           CASE WHEN author.is_banned = 1 AND (author.ban_expires_at IS NULL OR author.ban_expires_at > ?) THEN 1 ELSE 0 END AS post_author_banned,
           author.ban_expires_at AS post_author_ban_expires_at,
           author.ban_reason AS post_author_ban_reason,
           EXISTS(
             SELECT 1 FROM banned_build_authors ba
             WHERE ba.author_name = p.author_name COLLATE NOCASE AND ba.is_active = 1
           ) AS post_build_author_banned
    FROM reports r
    JOIN users reporter ON reporter.id = r.reporter_id
    JOIN posts p ON p.id = r.post_id
    JOIN users author ON author.id = p.user_id
    ${whereClause}
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT ? OFFSET ?
  `;

  const stmt = env.DB.prepare(query);
  const bound =
    statusFilter === "all"
      ? stmt.bind(now, limit, offset)
      : stmt.bind(now, statusFilter, limit, offset);

  const result = await bound.all();
  return jsonResponse({ reports: result.results ?? [], limit, offset, status: statusFilter }, 200, PRIVATE_NO_STORE_HEADERS);
}

async function handleAdminListBans(request: Request, env: Env): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if ("response" in auth) return auth.response;

  const now = Math.floor(Date.now() / 1000);
  const [authorsRes, usersRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ba.id, ba.author_name, ba.is_active, ba.reason, ba.banned_by, ba.banned_at,
              u.username AS banned_by_username
       FROM banned_build_authors ba
       LEFT JOIN users u ON u.id = ba.banned_by
       WHERE ba.is_active = 1
       ORDER BY ba.banned_at DESC, ba.id DESC`
    ),
    env.DB.prepare(
      `SELECT id, username, role, is_banned, banned_at, ban_expires_at, ban_reason, created_at
       FROM users
       WHERE is_banned = 1 AND (ban_expires_at IS NULL OR ban_expires_at > ?)
       ORDER BY banned_at DESC, id DESC`
    ).bind(now),
  ]);

  return jsonResponse(
    {
      banned_authors: (authorsRes?.results ?? []) as BannedAuthorRow[],
      banned_users: usersRes?.results ?? [],
    },
    200,
    PRIVATE_NO_STORE_HEADERS
  );
}

async function handleAdminAction(request: Request, env: Env): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if ("response" in auth) return auth.response;
  const admin = auth.admin;

  const body = await readJsonBody<{
    action?: unknown;
    post_id?: unknown;
    target_user_id?: unknown;
    author_name?: unknown;
    banned_author_id?: unknown;
    ban_build_author?: unknown;
    ban_duration_hours?: unknown;
    ban_expires_at?: unknown;
    report_id?: unknown;
    notes?: unknown;
  }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  let action = String(body.action ?? "").trim().toLowerCase();
  if (action === "ban") action = "ban_user";
  if (action === "unban") action = "unban_user";
  if (
    ![
      "restore",
      "remove",
      "dismiss",
      "ban_user",
      "unban_user",
      "ban_author",
      "unban_author",
    ].includes(action)
  ) {
    return errorResponse(
      "Invalid action. Must be restore, remove, dismiss, ban_user, unban_user, ban_author, or unban_author.",
      400
    );
  }

  const postId = body.post_id != null ? Number(body.post_id) : null;
  const reportId = body.report_id != null ? Number(body.report_id) : null;
  let targetUserId = body.target_user_id != null ? Number(body.target_user_id) : null;
  const bannedAuthorId = body.banned_author_id != null ? Number(body.banned_author_id) : null;
  const banBuildAuthor = Boolean(body.ban_build_author);
  const notes = String(body.notes ?? "").trim().slice(0, 500);

  if (postId !== null && (!Number.isInteger(postId) || postId <= 0)) {
    return errorResponse("Invalid post_id.", 400);
  }
  if (reportId !== null && (!Number.isInteger(reportId) || reportId <= 0)) {
    return errorResponse("Invalid report_id.", 400);
  }
  if (targetUserId !== null && (!Number.isInteger(targetUserId) || targetUserId <= 0)) {
    return errorResponse("Invalid target_user_id.", 400);
  }
  if (bannedAuthorId !== null && (!Number.isInteger(bannedAuthorId) || bannedAuthorId <= 0)) {
    return errorResponse("Invalid banned_author_id.", 400);
  }

  if (action === "restore") {
    if (!postId) return errorResponse("post_id is required for restore.", 400);

    const post = await env.DB.prepare("SELECT id, user_id FROM posts WHERE id = ?")
      .bind(postId)
      .first<{ id: number; user_id: number }>();
    if (!post) return errorResponse("Post not found.", 404);

    await env.DB.batch([
      env.DB.prepare(
        "UPDATE posts SET status = 'active', report_count = 0, updated_at = unixepoch() WHERE id = ?"
      ).bind(postId),
      env.DB.prepare(
        "UPDATE reports SET status = 'dismissed' WHERE post_id = ? AND status = 'open'"
      ).bind(postId),
      env.DB.prepare(
        `INSERT INTO moderation_actions (admin_id, action, post_id, target_user_id, report_id, notes)
         VALUES (?, 'restore', ?, ?, ?, ?)`
      ).bind(admin.id, postId, post.user_id, reportId, notes),
    ]);

    return jsonResponse({ ok: true, action: "restore", post_id: postId });
  }

  if (action === "remove") {
    if (!postId) return errorResponse("post_id is required for remove.", 400);

    const post = await env.DB.prepare("SELECT id, user_id, author_name FROM posts WHERE id = ?")
      .bind(postId)
      .first<{ id: number; user_id: number; author_name: string }>();
    if (!post) return errorResponse("Post not found.", 404);

    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        "UPDATE posts SET status = 'removed', updated_at = unixepoch() WHERE id = ?"
      ).bind(postId),
      env.DB.prepare(
        "UPDATE reports SET status = 'resolved' WHERE post_id = ? AND status = 'open'"
      ).bind(postId),
      env.DB.prepare(
        `INSERT INTO moderation_actions (admin_id, action, post_id, target_user_id, report_id, notes)
         VALUES (?, 'remove', ?, ?, ?, ?)`
      ).bind(admin.id, postId, post.user_id, reportId, notes),
    ];

    let bannedAuthorName: string | null = null;
    if (banBuildAuthor) {
      const normalizedAuthor = normalizeBuildAuthorName(body.author_name ?? post.author_name);
      if (normalizedAuthor) {
        bannedAuthorName = normalizedAuthor;
        statements.push(
          env.DB.prepare(
            `INSERT INTO banned_build_authors (author_name, is_active, reason, banned_by, banned_at, unbanned_by, unbanned_at)
             VALUES (?, 1, ?, ?, unixepoch(), NULL, NULL)
             ON CONFLICT(author_name) DO UPDATE SET
               is_active = 1,
               reason = excluded.reason,
               banned_by = excluded.banned_by,
               banned_at = unixepoch(),
               unbanned_by = NULL,
               unbanned_at = NULL`
          ).bind(normalizedAuthor, notes || `Removed reported post #${postId}`, admin.id),
          recordModerationEventStmt(env.DB, {
            adminId: admin.id,
            action: "ban_author",
            postId,
            targetUserId: post.user_id,
            targetAuthorName: normalizedAuthor,
            reportId,
            notes: notes || `Removed reported post #${postId}`,
          })
        );
      }
    }

    await env.DB.batch(statements);

    return jsonResponse({
      ok: true,
      action: "remove",
      post_id: postId,
      banned_author: bannedAuthorName,
    });
  }

  if (action === "dismiss") {
    if (!reportId && !postId) {
      return errorResponse("report_id or post_id is required for dismiss.", 400);
    }

    if (reportId) {
      const report = await env.DB.prepare("SELECT id, post_id FROM reports WHERE id = ?")
        .bind(reportId)
        .first<{ id: number; post_id: number }>();
      if (!report) return errorResponse("Report not found.", 404);

      await env.DB.batch([
        env.DB.prepare(
          `UPDATE posts
           SET report_count = CASE WHEN report_count > 0 THEN report_count - 1 ELSE 0 END,
               updated_at = unixepoch()
           WHERE id = ? AND EXISTS (SELECT 1 FROM reports WHERE id = ? AND status = 'open')`
        ).bind(report.post_id, reportId),
        env.DB.prepare("UPDATE reports SET status = 'dismissed' WHERE id = ? AND status = 'open'").bind(reportId),
        env.DB.prepare(
          `INSERT INTO moderation_actions (admin_id, action, post_id, target_user_id, report_id, notes)
           VALUES (?, 'dismiss', ?, NULL, ?, ?)`
        ).bind(admin.id, report.post_id, reportId, notes),
      ]);

      return jsonResponse({ ok: true, action: "dismiss", report_id: reportId, post_id: report.post_id });
    }

    // Dismiss all open reports for postId
    const post = await env.DB.prepare("SELECT id FROM posts WHERE id = ?")
      .bind(postId)
      .first<{ id: number }>();
    if (!post) return errorResponse("Post not found.", 404);

    await env.DB.batch([
      env.DB.prepare(
        "UPDATE reports SET status = 'dismissed' WHERE post_id = ? AND status = 'open'"
      ).bind(postId),
      env.DB.prepare(
        "UPDATE posts SET report_count = 0, updated_at = unixepoch() WHERE id = ?"
      ).bind(postId),
      env.DB.prepare(
        `INSERT INTO moderation_actions (admin_id, action, post_id, target_user_id, report_id, notes)
         VALUES (?, 'dismiss', ?, NULL, NULL, ?)`
      ).bind(admin.id, postId, notes),
    ]);

    return jsonResponse({ ok: true, action: "dismiss", post_id: postId });
  }

  if (action === "ban_author") {
    let rawAuthor = body.author_name;
    if ((rawAuthor == null || String(rawAuthor).trim() === "") && postId) {
      const post = await env.DB.prepare("SELECT author_name FROM posts WHERE id = ?")
        .bind(postId)
        .first<{ author_name: string }>();
      if (post) rawAuthor = post.author_name;
    }

    const authorName = normalizeBuildAuthorName(rawAuthor);
    if (!authorName) {
      return errorResponse(
        "A valid build author name is required (generic staticshiftracing.com fallback cannot be banned).",
        400
      );
    }

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO banned_build_authors (author_name, is_active, reason, banned_by, banned_at, unbanned_by, unbanned_at)
         VALUES (?, 1, ?, ?, unixepoch(), NULL, NULL)
         ON CONFLICT(author_name) DO UPDATE SET
           is_active = 1,
           reason = excluded.reason,
           banned_by = excluded.banned_by,
           banned_at = unixepoch(),
           unbanned_by = NULL,
           unbanned_at = NULL`
      ).bind(authorName, notes, admin.id),
      recordModerationEventStmt(env.DB, {
        adminId: admin.id,
        action: "ban_author",
        postId,
        targetAuthorName: authorName,
        reportId,
        notes,
      }),
    ]);

    return jsonResponse({ ok: true, action: "ban_author", author_name: authorName });
  }

  if (action === "unban_author") {
    let row: { id: number; author_name: string } | null = null;
    if (bannedAuthorId) {
      row = await env.DB.prepare(
        "SELECT id, author_name FROM banned_build_authors WHERE id = ?"
      )
        .bind(bannedAuthorId)
        .first<{ id: number; author_name: string }>();
    } else if (body.author_name != null && String(body.author_name).trim() !== "") {
      const authorName = String(body.author_name).trim();
      row = await env.DB.prepare(
        "SELECT id, author_name FROM banned_build_authors WHERE author_name = ? COLLATE NOCASE"
      )
        .bind(authorName)
        .first<{ id: number; author_name: string }>();
    }

    if (!row) {
      return errorResponse("Banned build author not found.", 404);
    }

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE banned_build_authors
         SET is_active = 0, unbanned_by = ?, unbanned_at = unixepoch()
         WHERE id = ?`
      ).bind(admin.id, row.id),
      recordModerationEventStmt(env.DB, {
        adminId: admin.id,
        action: "unban_author",
        postId,
        targetAuthorName: row.author_name,
        reportId,
        notes,
      }),
    ]);

    return jsonResponse({ ok: true, action: "unban_author", banned_author_id: row.id, author_name: row.author_name });
  }

  if (action === "unban_user") {
    if (!targetUserId) {
      return errorResponse("target_user_id is required for unban_user.", 400);
    }

    const targetUser = await env.DB.prepare("SELECT id, username FROM users WHERE id = ?")
      .bind(targetUserId)
      .first<{ id: number; username: string }>();
    if (!targetUser) return errorResponse("Target user not found.", 404);

    await env.DB.batch([
      env.DB.prepare(
        "UPDATE users SET is_banned = 0, banned_at = NULL, ban_expires_at = NULL, ban_reason = '' WHERE id = ?"
      ).bind(targetUserId),
      recordModerationEventStmt(env.DB, {
        adminId: admin.id,
        action: "unban_user",
        postId,
        targetUserId,
        reportId,
        notes,
      }),
      createNotificationStmt(env.DB, {
        userId: targetUserId,
        type: "user_unbanned",
        title: "Account ban lifted",
        message: notes || "Your account access has been restored by a moderator.",
        postId,
      }),
    ]);

    return jsonResponse({ ok: true, action: "unban_user", target_user_id: targetUserId }, 200, PRIVATE_NO_STORE_HEADERS);
  }

  // action === "ban_user"
  if (!targetUserId && postId) {
    const post = await env.DB.prepare("SELECT user_id FROM posts WHERE id = ?")
      .bind(postId)
      .first<{ user_id: number }>();
    if (post) targetUserId = post.user_id;
  }

  if (!targetUserId) {
    return errorResponse("target_user_id (or post_id) is required for ban_user.", 400);
  }
  if (targetUserId === admin.id) {
    return errorResponse("You cannot ban your own account.", 400);
  }

  const now = Math.floor(Date.now() / 1000);
  let banExpiresAt: number | null = null;
  if (body.ban_duration_hours != null && String(body.ban_duration_hours).trim() !== "") {
    const hours = Number(body.ban_duration_hours);
    if (!Number.isFinite(hours) || hours < 0 || hours > MAX_TEMP_BAN_HOURS) {
      return errorResponse(`ban_duration_hours must be between 0 (permanent) and ${MAX_TEMP_BAN_HOURS}.`, 400);
    }
    if (hours > 0) {
      banExpiresAt = now + Math.max(60, Math.round(hours * 3600));
    }
  } else if (body.ban_expires_at != null && String(body.ban_expires_at).trim() !== "") {
    const parsedExpires = Number(body.ban_expires_at);
    if (
      !Number.isInteger(parsedExpires) ||
      parsedExpires <= now ||
      parsedExpires > now + MAX_TEMP_BAN_HOURS * 3600
    ) {
      return errorResponse("ban_expires_at must be a valid future Unix timestamp (in seconds).", 400);
    }
    banExpiresAt = parsedExpires;
  }

  const targetUser = await env.DB.prepare("SELECT id, role FROM users WHERE id = ?")
    .bind(targetUserId)
    .first<{ id: number; role: string }>();
  if (!targetUser) return errorResponse("Target user not found.", 404);
  if (targetUser.role === "admin") {
    return errorResponse("Cannot ban another admin.", 403);
  }

  const banNote = notes || (banExpiresAt
    ? "Your account has been temporarily suspended by a moderator."
    : "Your account has been banned by a moderator.");
  const banNotifTitle = banExpiresAt ? "Account temporarily suspended" : "Account banned";

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE users SET is_banned = 1, banned_at = ?, ban_expires_at = ?, ban_reason = ? WHERE id = ?"
    ).bind(now, banExpiresAt, notes, targetUserId),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(targetUserId),
    env.DB.prepare(
      `INSERT INTO moderation_actions (admin_id, action, post_id, target_user_id, report_id, notes)
       VALUES (?, 'ban_user', ?, ?, ?, ?)`
    ).bind(admin.id, postId, targetUserId, reportId, notes),
    createNotificationStmt(env.DB, {
      userId: targetUserId,
      type: "user_banned",
      title: banNotifTitle,
      message: banNote,
      postId,
      banExpiresAt,
    }),
  ]);

  return jsonResponse(
    {
      ok: true,
      action: "ban_user",
      target_user_id: targetUserId,
      ban_expires_at: banExpiresAt,
      ban_reason: notes,
    },
    200,
    PRIVATE_NO_STORE_HEADERS
  );
}

// --- Link update requests (admin approval required; likes/saves preserved) ---

async function handleRequestLinkUpdate(
  request: Request,
  env: Env,
  postIdStr: string
): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const body = await readJsonBody<{ url?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const parsedUrl = parseStrictBuildUrl(String(body.url ?? ""));
  if (!parsedUrl) {
    return errorResponse("Only staticshiftracing.com/b/<id>/ URLs are allowed.", 400);
  }

  const existing = await env.DB.prepare(
    "SELECT id, user_id, build_id, url, status FROM posts WHERE id = ? LIMIT 1"
  )
    .bind(postId)
    .first<{ id: number; user_id: number; build_id: string; url: string; status: string }>();

  if (!existing || existing.status === "removed") {
    return errorResponse("Post not found.", 404);
  }
  if (existing.user_id !== user.id && user.role !== "admin") {
    return errorResponse("You can only request link updates for your own builds.", 403);
  }
  if (existing.build_id === parsedUrl.buildId) {
    return errorResponse("The new link is the same as the current build link.", 400);
  }
  if (await isLinkRestricted(env.DB, parsedUrl.buildId)) {
    return restrictedLinkResponse();
  }

  const dup = await env.DB.prepare(
    "SELECT id FROM posts WHERE build_id = ? AND id != ? AND status != 'removed' LIMIT 1"
  )
    .bind(parsedUrl.buildId, postId)
    .first<{ id: number }>();
  if (dup) {
    return errorResponse("That build URL is already posted on another build.", 409);
  }

  const metaResult = await getOrFetchBuildMetadata(env, parsedUrl, false);
  if (!metaResult.ok) {
    return errorResponse(metaResult.error, metaResult.status);
  }
  const meta = metaResult.meta;
  const bannedAuthor = await isBuildAuthorBanned(env.DB, meta.author);
  if (bannedAuthor) {
    return bannedAuthorResponse(bannedAuthor);
  }

  // Replace any prior pending request for this post so admins see the latest requested link
  const [, insertedRes] = await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM link_update_requests WHERE post_id = ? AND status = 'pending'"
    ).bind(postId),
    env.DB.prepare(
      `INSERT INTO link_update_requests
         (post_id, user_id, new_build_id, new_url, new_title, new_author_name, new_image_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
       RETURNING id, post_id, user_id, new_build_id, new_url, new_title, new_author_name, new_image_url, status, created_at`
    ).bind(
      postId,
      user.id,
      parsedUrl.buildId,
      parsedUrl.url,
      meta.title || "Shared Build",
      meta.author || "",
      meta.imageUrl || ""
    ),
  ]);

  const created = insertedRes?.results?.[0] ?? null;
  return jsonResponse({ ok: true, pending: true, request: created }, 201, PRIVATE_NO_STORE_HEADERS);
}

async function handleAdminListLinkUpdates(
  request: Request,
  env: Env,
  url: URL
): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if ("response" in auth) return auth.response;

  const statusFilter = (url.searchParams.get("status") || "pending").toLowerCase();
  if (!["pending", "approved", "rejected", "all"].includes(statusFilter)) {
    return errorResponse("Invalid status filter. Use pending, approved, rejected, or all.", 400);
  }

  const whereClause = statusFilter === "all" ? "" : "WHERE r.status = ?";
  const query = `
    SELECT r.id, r.post_id, r.user_id, r.new_build_id, r.new_url,
           r.new_title, r.new_author_name, r.new_image_url,
           r.status, r.review_notes, r.reviewed_at, r.created_at,
           u.username AS requester_username,
           p.url AS old_url, p.title AS old_title, p.author_name AS old_author_name,
           p.image_url AS old_image_url, p.like_count, p.favorite_count
    FROM link_update_requests r
    JOIN users u ON u.id = r.user_id
    JOIN posts p ON p.id = r.post_id
    ${whereClause}
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 100
  `;

  const stmt = env.DB.prepare(query);
  const res = statusFilter === "all" ? await stmt.all() : await stmt.bind(statusFilter).all();
  return jsonResponse({ requests: res.results ?? [], status: statusFilter }, 200, PRIVATE_NO_STORE_HEADERS);
}

async function handleAdminReviewLinkUpdate(
  request: Request,
  env: Env,
  reqIdStr: string
): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if ("response" in auth) return auth.response;
  const admin = auth.admin;

  const reqId = Number(reqIdStr);
  if (!Number.isInteger(reqId) || reqId <= 0) {
    return errorResponse("Invalid request ID.", 400);
  }

  const body = await readJsonBody<{ decision?: unknown; notes?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const decision = String(body.decision ?? "").trim().toLowerCase();
  if (decision !== "approve" && decision !== "reject") {
    return errorResponse("decision must be 'approve' or 'reject'.", 400);
  }
  const notes = String(body.notes ?? "").trim().slice(0, 500);

  const reqRow = await env.DB.prepare(
    `SELECT id, post_id, user_id, new_build_id, new_url, new_title, new_author_name, new_image_url, status
     FROM link_update_requests WHERE id = ? LIMIT 1`
  )
    .bind(reqId)
    .first<{
      id: number;
      post_id: number;
      user_id: number;
      new_build_id: string;
      new_url: string;
      new_title: string;
      new_author_name: string;
      new_image_url: string;
      status: string;
    }>();

  if (!reqRow) return errorResponse("Link update request not found.", 404);
  if (reqRow.status !== "pending") {
    return errorResponse("This request has already been reviewed.", 409);
  }

  if (decision === "reject") {
    await env.DB.prepare(
      `UPDATE link_update_requests
       SET status = 'rejected', reviewed_by = ?, review_notes = ?, reviewed_at = unixepoch()
       WHERE id = ?`
    )
      .bind(admin.id, notes, reqId)
      .run();
    return jsonResponse({ ok: true, id: reqId, status: "rejected" }, 200, PRIVATE_NO_STORE_HEADERS);
  }

  // Approve: update post link & metadata while strictly retaining like_count, favorite_count, post_likes, post_favorites
  const dup = await env.DB.prepare(
    "SELECT id FROM posts WHERE build_id = ? AND id != ? AND status != 'removed' LIMIT 1"
  )
    .bind(reqRow.new_build_id, reqRow.post_id)
    .first<{ id: number }>();
  if (dup) {
    return errorResponse("Another active post already uses this build link.", 409);
  }

  await env.DB.batch([
    env.DB.prepare(
      `UPDATE posts
       SET build_id = ?, url = ?, title = ?, author_name = ?, image_url = ?, updated_at = unixepoch()
       WHERE id = ?`
    ).bind(
      reqRow.new_build_id,
      reqRow.new_url,
      reqRow.new_title || "Shared Build",
      reqRow.new_author_name || "",
      reqRow.new_image_url || "",
      reqRow.post_id
    ),
    env.DB.prepare(
      `UPDATE link_update_requests
       SET status = 'approved', reviewed_by = ?, review_notes = ?, reviewed_at = unixepoch()
       WHERE id = ?`
    ).bind(admin.id, notes, reqId),
  ]);

  return jsonResponse(
    { ok: true, id: reqId, post_id: reqRow.post_id, status: "approved" },
    200,
    PRIVATE_NO_STORE_HEADERS
  );
}

// --- Router ---

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();

    if (!path.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }

    try {
      // Pre-D1 payload size cap for mutating API requests
      if (method === "POST" || method === "PUT" || method === "PATCH") {
        const clHeader = request.headers.get("Content-Length");
        if (clHeader !== null) {
          const cl = Number(clHeader);
          if (Number.isFinite(cl) && cl > MAX_JSON_BODY_BYTES) {
            return errorResponse("Request body too large.", 413);
          }
        }
      }

      // Lightweight per-isolate IP rate limiting BEFORE touching D1.
      // NOTE: Per-isolate memory resets on cold starts and is not shared across PoPs.
      const ip = getClientIp(request);
      if (path === "/api/auth/register" || path === "/api/auth/forgot" || path === "/api/auth/email/request-code") {
        if (method === "POST") {
          const rl = checkRateLimit(`ip:${ip}:auth-strict:${path}`, 5, 60_000, 1500);
          if (!rl.allowed) return rl.response;
        }
      } else if (path.startsWith("/api/auth/") && method === "POST") {
        const rl = checkRateLimit(`ip:${ip}:auth:${path}`, 12, 60_000, 300);
        if (!rl.allowed) return rl.response;
      } else if (path === "/api/reports" && method === "POST") {
        const rl = checkRateLimit(`ip:${ip}:reports`, 8, 60_000, 1500);
        if (!rl.allowed) return rl.response;
      } else if (/^\/api\/posts\/\d+\/(like|favorite)$/.test(path) && method === "POST") {
        const rl = checkRateLimit(`ip:${ip}:toggle:${path}`, 30, 60_000, 300);
        if (!rl.allowed) return rl.response;
      } else if (path === "/api/posts" && method === "POST") {
        const rl = checkRateLimit(`ip:${ip}:post-create`, 20, 60_000, 250);
        if (!rl.allowed) return rl.response;
      } else if (/^\/api\/posts\/\d+(?:\/refresh)?$/.test(path) && (method === "PATCH" || method === "PUT" || method === "DELETE" || method === "POST")) {
        const rl = checkRateLimit(`ip:${ip}:post-write`, 15, 60_000, 300);
        if (!rl.allowed) return rl.response;
      } else if (path === "/api/scrape" && method === "GET") {
        const rl = checkRateLimit(`ip:${ip}:scrape`, 15, 60_000, 300);
        if (!rl.allowed) return rl.response;
      } else if (path === "/api/admin/actions" && method === "POST") {
        const rl = checkRateLimit(`ip:${ip}:admin`, 30, 60_000, 200);
        if (!rl.allowed) return rl.response;
      }

      await ensureSchema(env.DB);

      // Auth routes
      if (path === "/api/auth/register" && method === "POST") {
        return await handleRegister(request, env);
      }
      if (path === "/api/auth/login" && method === "POST") {
        return await handleLogin(request, env);
      }
      if (path === "/api/auth/logout" && method === "POST") {
        return await handleLogout(request, env);
      }
      if (path === "/api/auth/me" && method === "GET") {
        return await handleMe(request, env);
      }
      if (path === "/api/auth/email/request-code" && method === "POST") {
        return await handleRequestEmailCode(request, env);
      }
      if (path === "/api/auth/email/verify" && method === "POST") {
        return await handleVerifyEmailCode(request, env);
      }
      if ((path === "/api/auth/email" && method === "DELETE") || (path === "/api/auth/email/remove" && method === "POST")) {
        return await handleRemoveEmail(request, env);
      }
      if (path === "/api/auth/forgot" && method === "POST") {
        return await handleForgotPassword(request, env);
      }
      if (path === "/api/auth/reset" && method === "POST") {
        return await handleResetPassword(request, env);
      }

      // Public user profile route
      const userProfileMatch = path.match(/^\/api\/users\/([^/]+)$/);
      if (userProfileMatch && method === "GET") {
        return await handleGetUserProfile(request, env, userProfileMatch[1]);
      }

      // Cache-first metadata scrape route
      if (path === "/api/scrape" && method === "GET") {
        return await handleScrape(request, env, url);
      }

      // Posts routes
      if (path === "/api/posts" && method === "GET") {
        return await handleListPosts(request, env, url);
      }
      if (path === "/api/posts" && method === "POST") {
        return await handleCreatePost(request, env);
      }
      const postMatch = path.match(/^\/api\/posts\/(\d+)$/);
      if (postMatch && method === "GET") {
        return await handleGetPost(request, env, postMatch[1]);
      }
      if (postMatch && (method === "PATCH" || method === "PUT")) {
        return await handleUpdatePost(request, env, postMatch[1]);
      }
      if (postMatch && method === "DELETE") {
        return await handleDeletePost(request, env, postMatch[1]);
      }
      const likeMatch = path.match(/^\/api\/posts\/(\d+)\/like$/);
      if (likeMatch && method === "POST") {
        return await handleToggleLike(request, env, likeMatch[1]);
      }
      const favoriteMatch = path.match(/^\/api\/posts\/(\d+)\/favorite$/);
      if (favoriteMatch && method === "POST") {
        return await handleToggleFavorite(request, env, favoriteMatch[1]);
      }
      const favoritesListMatch = path.match(/^\/api\/posts\/(\d+)\/favorites$/);
      if (favoritesListMatch && method === "GET") {
        return await handleGetPostFavorites(request, env, favoritesListMatch[1]);
      }
      const refreshMatch = path.match(/^\/api\/posts\/(\d+)\/refresh$/);
      if (refreshMatch && method === "POST") {
        return await handleRefreshPost(request, env, refreshMatch[1]);
      }
      const linkUpdateMatch = path.match(/^\/api\/posts\/(\d+)\/link-update$/);
      if (linkUpdateMatch && method === "POST") {
        return await handleRequestLinkUpdate(request, env, linkUpdateMatch[1]);
      }

      // Reports route
      if (path === "/api/reports" && method === "POST") {
        return await handleCreateReport(request, env);
      }

      // Notification routes
      if (path === "/api/notifications/unread-count" && method === "GET") {
        return await handleGetUnreadNotificationCount(request, env);
      }
      if (path === "/api/notifications" && method === "GET") {
        return await handleListNotifications(request, env, url);
      }
      if (path === "/api/notifications/read-all" && method === "POST") {
        return await handleMarkAllNotificationsRead(request, env);
      }
      const notifReadMatch = path.match(/^\/api\/notifications\/(\d+)\/read$/);
      if (notifReadMatch && method === "POST") {
        return await handleMarkNotificationRead(request, env, notifReadMatch[1]);
      }

      // Admin routes
      if (path === "/api/admin/reports" && method === "GET") {
        return await handleAdminListReports(request, env, url);
      }
      if (path === "/api/admin/bans" && method === "GET") {
        return await handleAdminListBans(request, env);
      }
      if (path === "/api/admin/link-updates" && method === "GET") {
        return await handleAdminListLinkUpdates(request, env, url);
      }
      const adminLinkUpdateMatch = path.match(/^\/api\/admin\/link-updates\/(\d+)$/);
      if (adminLinkUpdateMatch && method === "POST") {
        return await handleAdminReviewLinkUpdate(request, env, adminLinkUpdateMatch[1]);
      }
      if (path === "/api/admin/actions" && method === "POST") {
        return await handleAdminAction(request, env);
      }

      return errorResponse("Not found.", 404);
    } catch (err) {
      console.error("Unhandled API error:", err);
      return errorResponse("Internal server error.", 500);
    }
  },
} satisfies ExportedHandler<Env>;
