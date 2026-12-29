export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: "user" | "admin";
  is_banned: number;
  banned_at: number | null;
  created_at: number;
}

interface PublicUser {
  id: number;
  username: string;
  role: "user" | "admin";
  is_banned: number;
  created_at: number;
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
  report_count: number;
  created_at: number;
  updated_at: number;
  username?: string;
  liked_by_me?: number;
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

const SESSION_COOKIE_NAME = "mbl_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const PBKDF2_ITERATIONS = 100_000;
const REPORT_QUARANTINE_THRESHOLD = 3;
const FEED_PAGE_SIZE = 20;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const SCRAPE_TIMEOUT_MS = 8_000;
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
          role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
          is_banned INTEGER NOT NULL DEFAULT 0 CHECK (is_banned IN (0, 1)),
          banned_at INTEGER,
          created_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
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
        `CREATE TABLE IF NOT EXISTS post_likes (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL DEFAULT (unixepoch()),
          PRIMARY KEY (user_id, post_id)
        )`,
        `CREATE INDEX IF NOT EXISTS idx_post_likes_post ON post_likes (post_id)`,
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
      ];
      await db.batch(statements.map((sql) => db.prepare(sql)));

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

function jsonResponse(data: unknown, status = 200, headers?: HeadersInit): Response {
  const h = new Headers(headers);
  h.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, headers: h });
}

function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

async function readJsonBody<T extends Record<string, unknown>>(request: Request): Promise<T | null> {
  try {
    const data = await request.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    return data as T;
  } catch {
    return null;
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

async function getAuthenticatedUser(request: Request, env: Env): Promise<UserRow | null> {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.username, u.password_hash, u.role, u.is_banned, u.banned_at, u.created_at, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first<UserRow & { expires_at: number }>();

  if (!row) return null;

  const now = Math.floor(Date.now() / 1000);
  if (row.expires_at <= now || row.is_banned === 1) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }

  return row;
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
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// --- Auth Handlers ---

async function handleRegister(request: Request, env: Env): Promise<Response> {
  const body = await readJsonBody<{ username?: unknown; password?: unknown }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");

  if (!/^[a-zA-Z0-9_-]{3,32}$/.test(username)) {
    return errorResponse("Username must be 3-32 characters (letters, numbers, _ or -).", 400);
  }
  if (password.length < 8 || password.length > 128) {
    return errorResponse("Password must be 8-128 characters.", 400);
  }

  const passwordHash = await hashPassword(password);

  try {
    const inserted = await env.DB.prepare(
      `INSERT INTO users (username, password_hash, role)
       VALUES (?, ?, 'user')
       RETURNING id, username, password_hash, role, is_banned, banned_at, created_at`
    )
      .bind(username, passwordHash)
      .first<UserRow>();

    if (!inserted) return errorResponse("Failed to create user.", 500);

    const token = await createSession(inserted.id, env);
    return jsonResponse(
      { user: toPublicUser(inserted) },
      201,
      { "Set-Cookie": buildSessionCookie(token, SESSION_TTL_SECONDS) }
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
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
    `SELECT id, username, password_hash, role, is_banned, banned_at, created_at
     FROM users
     WHERE username = ?`
  )
    .bind(username)
    .first<UserRow>();

  if (!user) return errorResponse("Invalid username or password.", 401);

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) return errorResponse("Invalid username or password.", 401);

  if (user.is_banned === 1) {
    return errorResponse("Your account has been banned.", 403);
  }

  const token = await createSession(user.id, env);
  return jsonResponse(
    { user: toPublicUser(user) },
    200,
    { "Set-Cookie": buildSessionCookie(token, SESSION_TTL_SECONDS) }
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
    { "Set-Cookie": buildSessionCookie("", 0) }
  );
}

async function handleMe(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) {
    return jsonResponse({ user: null }, 401);
  }
  return jsonResponse({ user: toPublicUser(user) }, 200);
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
  const statusCondition = isViewingOwnPosts ? "status != 'removed'" : "status = 'active'";
  const qualifiedStatusCondition = isViewingOwnPosts ? "p.status != 'removed'" : "p.status = 'active'";

  if (sortParam === "random") {
    const boundsStmt = filterUserId !== null
      ? env.DB.prepare(
          `SELECT COUNT(*) AS total, MIN(id) AS min_id, MAX(id) AS max_id
           FROM posts
           WHERE ${statusCondition} AND user_id = ?`
        ).bind(filterUserId)
      : env.DB.prepare(
          `SELECT COUNT(*) AS total, MIN(id) AS min_id, MAX(id) AS max_id
           FROM posts
           WHERE ${statusCondition}`
        );

    const bounds = await boundsStmt.first<{ total: number; min_id: number | null; max_id: number | null }>();
    const total = bounds?.total ?? 0;

    if (!bounds || total === 0 || bounds.min_id === null || bounds.max_id === null) {
      return jsonResponse({
        posts: [],
        sort: "random",
        page: 1,
        limit,
        offset: 0,
        total: 0,
        total_pages: 1,
        has_more: false,
      });
    }

    const pivot = randomIntInclusive(bounds.min_id, bounds.max_id);
    const userFilterClause = filterUserId !== null ? "AND p.user_id = ?" : "";
    const firstBind = filterUserId !== null ? [viewerId, filterUserId, pivot, limit] : [viewerId, pivot, limit];
    const firstBatch = await env.DB.prepare(
      `SELECT p.*, u.username,
              EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE ${qualifiedStatusCondition} ${userFilterClause} AND p.id >= ?
       ORDER BY p.id ASC
       LIMIT ?`
    )
      .bind(...firstBind)
      .all<PostRow>();

    let rows = firstBatch.results ?? [];
    if (rows.length < limit) {
      const remaining = limit - rows.length;
      const wrapBind = filterUserId !== null ? [viewerId, filterUserId, pivot, remaining] : [viewerId, pivot, remaining];
      const wrapBatch = await env.DB.prepare(
        `SELECT p.*, u.username,
                EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
         FROM posts p
         JOIN users u ON u.id = p.user_id
         WHERE ${qualifiedStatusCondition} ${userFilterClause} AND p.id < ?
         ORDER BY p.id ASC
         LIMIT ?`
      )
        .bind(...wrapBind)
        .all<PostRow>();
      rows = rows.concat(wrapBatch.results ?? []);
    }

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return jsonResponse({
      posts: shuffleArray(rows).map(formatPost),
      sort: "random",
      page: 1,
      limit,
      offset: 0,
      total,
      total_pages: totalPages,
      has_more: total > limit,
    });
  }

  const orderBy =
    sortParam === "popular"
      ? "p.like_count DESC, p.created_at DESC"
      : "p.created_at DESC, p.id DESC";

  const userFilterClause = filterUserId !== null ? "AND p.user_id = ?" : "";
  const countStmt = filterUserId !== null
    ? env.DB.prepare(`SELECT COUNT(*) AS total FROM posts WHERE ${statusCondition} AND user_id = ?`).bind(filterUserId)
    : env.DB.prepare(`SELECT COUNT(*) AS total FROM posts WHERE ${statusCondition}`);
  const countRow = await countStmt.first<{ total: number }>();
  const total = countRow?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safeOffset = Math.min(offset, Math.max(0, (totalPages - 1) * limit));
  const safePage = Math.floor(safeOffset / limit) + 1;

  const listBind = filterUserId !== null ? [viewerId, filterUserId, limit, safeOffset] : [viewerId, limit, safeOffset];

  const result = await env.DB.prepare(
    `SELECT p.*, u.username,
            EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
     FROM posts p
     JOIN users u ON u.id = p.user_id
     WHERE ${qualifiedStatusCondition} ${userFilterClause}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`
  )
    .bind(...listBind)
    .all<PostRow>();

  return jsonResponse({
    posts: (result.results ?? []).map(formatPost),
    sort: sortParam,
    page: safePage,
    limit,
    offset: safeOffset,
    total,
    total_pages: totalPages,
    has_more: safePage < totalPages,
  });
}

async function handleGetPost(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const currentUser = await getAuthenticatedUser(request, env);
  const viewerId = currentUser ? currentUser.id : -1;

  const row = await env.DB.prepare(
    `SELECT p.*, u.username,
            EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me
     FROM posts p
     JOIN users u ON u.id = p.user_id
     WHERE p.id = ?`
  )
    .bind(viewerId, postId)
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

  return jsonResponse({ post: formatPost(row) });
}

async function handleScrape(request: Request, env: Env, url: URL): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const rawUrl = url.searchParams.get("url") ?? "";
  const parsedUrl = parseStrictBuildUrl(rawUrl);
  if (!parsedUrl) {
    return errorResponse("Invalid build URL. Expected https://www.staticshiftracing.com/b/<buildId>/", 400);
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

  const existing = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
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
     RETURNING *`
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

  const sanitizedTags = sanitizeTags(body.tags);
  if (!hasCarTag(sanitizedTags)) {
    return errorResponse("A Car category tag is required when submitting a build.", 400);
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
  const notes = String(body.notes ?? "").trim().slice(0, 1000);

  try {
    const inserted = await env.DB.prepare(
      `INSERT INTO posts (user_id, build_id, url, title, author_name, image_url, tags, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       RETURNING *`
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

  const existing = await env.DB.prepare("SELECT * FROM posts WHERE id = ?")
    .bind(postId)
    .first<PostRow>();
  if (!existing || existing.status === "removed") {
    return errorResponse("Post not found.", 404);
  }

  if (existing.user_id !== user.id && user.role !== "admin") {
    return errorResponse("You can only edit your own builds.", 403);
  }

  const body = await readJsonBody<{
    title?: unknown;
    author_name?: unknown;
    image_url?: unknown;
    tags?: unknown;
    notes?: unknown;
  }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  const title =
    body.title !== undefined ? String(body.title ?? "").trim().slice(0, 120) : existing.title;
  const authorName =
    body.author_name !== undefined
      ? String(body.author_name ?? "").trim().slice(0, 80)
      : existing.author_name;
  const imageUrl =
    body.image_url !== undefined ? sanitizeHttpUrl(body.image_url) : existing.image_url;
  const tags =
    body.tags !== undefined ? JSON.stringify(sanitizeTags(body.tags)) : existing.tags;
  const notes =
    body.notes !== undefined ? String(body.notes ?? "").trim().slice(0, 1000) : existing.notes;

  const updated = await env.DB.prepare(
    `UPDATE posts
     SET title = ?, author_name = ?, image_url = ?, tags = ?, notes = ?, updated_at = unixepoch()
     WHERE id = ?
     RETURNING *`
  )
    .bind(title, authorName, imageUrl, tags, notes, postId)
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
  });
}

async function handleDeletePost(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const existing = await env.DB.prepare("SELECT id, user_id, status FROM posts WHERE id = ?")
    .bind(postId)
    .first<{ id: number; user_id: number; status: string }>();
  if (!existing || existing.status === "removed") {
    return errorResponse("Post not found.", 404);
  }

  if (existing.user_id !== user.id && user.role !== "admin") {
    return errorResponse("You can only delete your own builds.", 403);
  }

  await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(postId).run();
  return jsonResponse({ ok: true, id: postId });
}

async function handleToggleLike(request: Request, env: Env, postIdStr: string): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const postId = Number(postIdStr);
  if (!Number.isInteger(postId) || postId <= 0) {
    return errorResponse("Invalid post ID.", 400);
  }

  const post = await env.DB.prepare("SELECT id, status FROM posts WHERE id = ?")
    .bind(postId)
    .first<{ id: number; status: string }>();

  if (!post || post.status !== "active") {
    return errorResponse("Post not found.", 404);
  }

  const now = Math.floor(Date.now() / 1000);

  try {
    const existingLike = await env.DB.prepare(
      "SELECT 1 AS liked FROM post_likes WHERE user_id = ? AND post_id = ?"
    )
      .bind(user.id, postId)
      .first<{ liked: number }>();

    const shouldLike = !existingLike;

    const statements = shouldLike
      ? [
          env.DB.prepare("INSERT OR IGNORE INTO post_likes (user_id, post_id) VALUES (?, ?)").bind(
            user.id,
            postId
          ),
          env.DB.prepare(
            `UPDATE posts
             SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = ?),
                 updated_at = ?
             WHERE id = ?`
          ).bind(postId, now, postId),
          env.DB.prepare("SELECT like_count FROM posts WHERE id = ?").bind(postId),
        ]
      : [
          env.DB.prepare("DELETE FROM post_likes WHERE user_id = ? AND post_id = ?").bind(
            user.id,
            postId
          ),
          env.DB.prepare(
            `UPDATE posts
             SET like_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = ?),
                 updated_at = ?
             WHERE id = ?`
          ).bind(postId, now, postId),
          env.DB.prepare("SELECT like_count FROM posts WHERE id = ?").bind(postId),
        ];

    const batchResults = await env.DB.batch(statements);
    const countRow = batchResults[2]?.results?.[0] as { like_count: number } | undefined;

    return jsonResponse({
      post_id: postId,
      liked: shouldLike,
      like_count: countRow?.like_count ?? 0,
    });
  } catch (err) {
    console.error("handleToggleLike failed:", { postId, userId: user.id, error: err });
    return errorResponse("Failed to toggle like.", 500);
  }
}

// --- Reports Handler ---

async function handleCreateReport(request: Request, env: Env): Promise<Response> {
  const user = await getAuthenticatedUser(request, env);
  if (!user) return errorResponse("Authentication required.", 401);

  const body = await readJsonBody<{
    post_id?: unknown;
    postId?: unknown;
    reason?: unknown;
    details?: unknown;
  }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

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

  const post = await env.DB.prepare("SELECT id, status FROM posts WHERE id = ?")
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
    const batchResults = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO reports (post_id, reporter_id, reason, custom_reason, details) VALUES (?, ?, ?, ?, ?)"
      ).bind(postId, user.id, storedReason, storedCustomReason, details),
      env.DB.prepare(
        `UPDATE posts
         SET report_count = (SELECT COUNT(*) FROM reports WHERE post_id = ? AND status = 'open'),
             status = CASE
               WHEN status = 'active'
                AND (SELECT COUNT(*) FROM reports WHERE post_id = ? AND status = 'open') >= ?
               THEN 'quarantined'
               ELSE status
             END,
             updated_at = unixepoch()
         WHERE id = ?`
      ).bind(postId, postId, REPORT_QUARANTINE_THRESHOLD, postId),
      env.DB.prepare("SELECT id, status, report_count FROM posts WHERE id = ?").bind(postId),
    ]);

    const updatedPost = batchResults[2]?.results?.[0] as
      | { id: number; status: string; report_count: number }
      | undefined;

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
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE")) {
      return errorResponse("You have already reported this post.", 409);
    }
    return errorResponse("Failed to submit report.", 500);
  }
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
           author.username AS post_author_username, author.is_banned AS post_author_banned,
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
      ? stmt.bind(limit, offset)
      : stmt.bind(statusFilter, limit, offset);

  const result = await bound.all();
  return jsonResponse({ reports: result.results ?? [], limit, offset, status: statusFilter });
}

async function handleAdminListBans(request: Request, env: Env): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if ("response" in auth) return auth.response;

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
      `SELECT id, username, role, is_banned, banned_at, created_at
       FROM users
       WHERE is_banned = 1
       ORDER BY banned_at DESC, id DESC`
    ),
  ]);

  return jsonResponse({
    banned_authors: (authorsRes?.results ?? []) as BannedAuthorRow[],
    banned_users: usersRes?.results ?? [],
  });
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
        env.DB.prepare("UPDATE reports SET status = 'dismissed' WHERE id = ?").bind(reportId),
        env.DB.prepare(
          `UPDATE posts
           SET report_count = (SELECT COUNT(*) FROM reports WHERE post_id = ? AND status = 'open'),
               updated_at = unixepoch()
           WHERE id = ?`
        ).bind(report.post_id, report.post_id),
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
        "UPDATE users SET is_banned = 0, banned_at = NULL WHERE id = ?"
      ).bind(targetUserId),
      recordModerationEventStmt(env.DB, {
        adminId: admin.id,
        action: "unban_user",
        postId,
        targetUserId,
        reportId,
        notes,
      }),
    ]);

    return jsonResponse({ ok: true, action: "unban_user", target_user_id: targetUserId });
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

  const targetUser = await env.DB.prepare("SELECT id, role FROM users WHERE id = ?")
    .bind(targetUserId)
    .first<{ id: number; role: string }>();
  if (!targetUser) return errorResponse("Target user not found.", 404);
  if (targetUser.role === "admin") {
    return errorResponse("Cannot ban another admin.", 403);
  }

  await env.DB.batch([
    env.DB.prepare(
      "UPDATE users SET is_banned = 1, banned_at = unixepoch() WHERE id = ?"
    ).bind(targetUserId),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(targetUserId),
    env.DB.prepare(
      `INSERT INTO moderation_actions (admin_id, action, post_id, target_user_id, report_id, notes)
       VALUES (?, 'ban_user', ?, ?, ?, ?)`
    ).bind(admin.id, postId, targetUserId, reportId, notes),
  ]);

  return jsonResponse({ ok: true, action: "ban_user", target_user_id: targetUserId });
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
      const refreshMatch = path.match(/^\/api\/posts\/(\d+)\/refresh$/);
      if (refreshMatch && method === "POST") {
        return await handleRefreshPost(request, env, refreshMatch[1]);
      }

      // Reports route
      if (path === "/api/reports" && method === "POST") {
        return await handleCreateReport(request, env);
      }

      // Admin routes
      if (path === "/api/admin/reports" && method === "GET") {
        return await handleAdminListReports(request, env, url);
      }
      if (path === "/api/admin/bans" && method === "GET") {
        return await handleAdminListBans(request, env);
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
