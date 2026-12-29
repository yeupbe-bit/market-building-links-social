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

const SESSION_COOKIE_NAME = "mbl_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const PBKDF2_ITERATIONS = 100_000;
const REPORT_QUARANTINE_THRESHOLD = 3;
const VALID_REPORT_REASONS = new Set(["spam", "scam", "malware", "bad_link", "other"]);

let schemaReady: Promise<void> | null = null;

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
          reason TEXT NOT NULL CHECK (reason IN ('spam', 'scam', 'malware', 'bad_link', 'other')),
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
          action TEXT NOT NULL CHECK (action IN ('restore', 'remove', 'dismiss', 'ban_user')),
          post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
          target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
          report_id INTEGER REFERENCES reports(id) ON DELETE SET NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL DEFAULT (unixepoch())
        )`,
        `CREATE INDEX IF NOT EXISTS idx_moderation_actions_created ON moderation_actions (created_at DESC)`,
      ];
      await db.batch(statements.map((sql) => db.prepare(sql)));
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

  const limitRaw = Number(url.searchParams.get("limit") ?? 50);
  const offsetRaw = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.trunc(limitRaw))) : 50;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.trunc(offsetRaw)) : 0;

  const userIdParam = url.searchParams.get("user_id");
  let filterUserId: number | null = null;
  if (userIdParam !== null && userIdParam !== "") {
    const parsedUserId = Number(userIdParam);
    if (!Number.isInteger(parsedUserId) || parsedUserId <= 0) {
      return errorResponse("Invalid user_id parameter.", 400);
    }
    filterUserId = parsedUserId;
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

    if (!bounds || bounds.total === 0 || bounds.min_id === null || bounds.max_id === null) {
      return jsonResponse({ posts: [], sort: "random", limit, offset: 0 });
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

    return jsonResponse({
      posts: shuffleArray(rows).map(formatPost),
      sort: "random",
      limit,
      offset: 0,
    });
  }

  const orderBy =
    sortParam === "popular"
      ? "p.like_count DESC, p.created_at DESC"
      : "p.created_at DESC, p.id DESC";

  const userFilterClause = filterUserId !== null ? "AND p.user_id = ?" : "";
  const listBind = filterUserId !== null ? [viewerId, filterUserId, limit, offset] : [viewerId, limit, offset];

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
    limit,
    offset,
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

  const title = String(body.title ?? "").trim().slice(0, 120);
  const authorName = String(body.author_name ?? "").trim().slice(0, 80);
  const imageUrl = sanitizeHttpUrl(body.image_url);
  const tags = JSON.stringify(sanitizeTags(body.tags));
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

  const reason = String(body.reason ?? "").trim().toLowerCase();
  if (!VALID_REPORT_REASONS.has(reason)) {
    return errorResponse(
      "Invalid reason. Must be one of: spam, scam, malware, bad_link, other.",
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

  try {
    const batchResults = await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO reports (post_id, reporter_id, reason, details) VALUES (?, ?, ?, ?)"
      ).bind(postId, user.id, reason, details),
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
    SELECT r.id, r.post_id, r.reporter_id, r.reason, r.details, r.status, r.created_at,
           reporter.username AS reporter_username,
           p.url AS post_url, p.title AS post_title, p.author_name AS post_author_name,
           p.image_url AS post_image_url, p.tags AS post_tags, p.notes AS post_notes,
           p.like_count AS post_like_count, p.created_at AS post_created_at,
           p.status AS post_status, p.report_count AS post_report_count,
           p.user_id AS post_author_id,
           author.username AS post_author_username, author.is_banned AS post_author_banned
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

async function handleAdminAction(request: Request, env: Env): Promise<Response> {
  const auth = await requireAdmin(request, env);
  if ("response" in auth) return auth.response;
  const admin = auth.admin;

  const body = await readJsonBody<{
    action?: unknown;
    post_id?: unknown;
    target_user_id?: unknown;
    report_id?: unknown;
    notes?: unknown;
  }>(request);
  if (!body) return errorResponse("Invalid JSON body.", 400);

  let action = String(body.action ?? "").trim().toLowerCase();
  if (action === "ban") action = "ban_user";
  if (!["restore", "remove", "dismiss", "ban_user"].includes(action)) {
    return errorResponse("Invalid action. Must be restore, remove, dismiss, or ban_user.", 400);
  }

  const postId = body.post_id != null ? Number(body.post_id) : null;
  const reportId = body.report_id != null ? Number(body.report_id) : null;
  let targetUserId = body.target_user_id != null ? Number(body.target_user_id) : null;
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

    const post = await env.DB.prepare("SELECT id, user_id FROM posts WHERE id = ?")
      .bind(postId)
      .first<{ id: number; user_id: number }>();
    if (!post) return errorResponse("Post not found.", 404);

    await env.DB.batch([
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
    ]);

    return jsonResponse({ ok: true, action: "remove", post_id: postId });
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

      // Reports route
      if (path === "/api/reports" && method === "POST") {
        return await handleCreateReport(request, env);
      }

      // Admin routes
      if (path === "/api/admin/reports" && method === "GET") {
        return await handleAdminListReports(request, env, url);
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
