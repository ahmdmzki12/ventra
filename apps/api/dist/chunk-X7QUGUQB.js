var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/config/env.ts
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
function loadDotenv(path = ".env") {
  try {
    process.loadEnvFile(path);
  } catch {
  }
}
var bool = (d) => z.string().optional().transform((v) => v === void 0 || v === "" ? d : !["0", "false", "no", "off"].includes(v.trim().toLowerCase()));
var int = (d) => z.coerce.number().int().nonnegative().default(d);
var list = z.string().default("").transform((v) => v.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
var envSchema = z.object({
  // Unset = production (safe default: no dev mailer printing links, secure cookies). Local .env sets development.
  NODE_ENV: z.enum(["development", "production", "test"]).default("production"),
  HOST: z.string().default("127.0.0.1"),
  // A number, or (on some hosts) a socket path handed over by the platform
  PORT: z.string().default("3000").transform((v) => /^\d+$/.test(v.trim()) ? Number(v) : v.trim()),
  PUBLIC_BASE_URL: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.string().default(""),
  // Shared hosting limits connections per database user: keep the pool small
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(5),
  // Empty = ~/ventra-data/uploads in production (outside the app folder, which is replaced on every redeploy)
  UPLOAD_DIR: z.string().default(""),
  MAX_UPLOAD_MB: int(8),
  MAX_UPLOADS_PER_MISSION: int(5),
  UPLOAD_RETENTION_DAYS: int(30),
  LLM_PROVIDER: z.string().default("").transform((v) => v.toLowerCase()),
  GEMINI_API_KEY: z.string().default(""),
  ANTHROPIC_API_KEY: z.string().default(""),
  LLM_TEXT_MODEL: z.string().default(""),
  LLM_VISION_MODEL: z.string().default(""),
  LLM_FALLBACK_MODELS: z.string().default(""),
  SEARCH_PROVIDER: z.string().default("").transform((v) => v.toLowerCase()),
  TAVILY_API_KEY: z.string().default(""),
  BRAVE_SEARCH_API_KEY: z.string().default(""),
  PAGE_READER: z.string().default("tavily").transform((v) => v.toLowerCase()),
  URL_FETCH_TIMEOUT_S: int(10),
  MISSION_MAX_SEARCHES: int(25),
  MISSION_MAX_FETCHES: int(20),
  MISSION_MAX_VISION_CALLS: int(5),
  MISSION_MAX_LLM_CALLS: int(30),
  // Missions run inside the web process (shared hosting has no background workers): keep this small
  MISSION_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(2),
  SMART_MAX_PREMIUM_PCT: int(30),
  SMART_AGENT: bool(true),
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: int(465),
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  MAIL_FROM: z.string().default(""),
  // Brevo HTTP API key (xkeysib-...): sends over https (port 443) instead of SMTP, for hosts that block outgoing SMTP
  BREVO_API_KEY: z.string().default(""),
  EMAIL_VERIFY_HOURS: int(24),
  PASSWORD_RESET_MINUTES: int(60),
  EMAIL_DNS_CHECK: bool(true),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  APPLE_CLIENT_ID: z.string().default(""),
  APPLE_CLIENT_SECRET: z.string().default(""),
  // Cloudflare Web Analytics token (dash.cloudflare.com -> Analytics & Logs -> Web Analytics); empty = no analytics
  CF_ANALYTICS_TOKEN: z.string().trim().default(""),
  SESSION_DAYS: z.coerce.number().int().min(1).default(30),
  GUEST_MISSIONS: int(1),
  GUEST_PER_IP_DAYS: int(30),
  REGISTER_PER_HOUR: int(8),
  // Accounts with these emails get the admin role (on shared hosting there may be no terminal to run the CLI)
  ADMIN_EMAILS: list,
  // How many proxies sit in front of the app. Hostinger: 1. Trusting "all" would let a client fake its IP with X-Forwarded-For.
  TRUST_PROXY: z.string().default("1").transform((v) => {
    const t = v.trim().toLowerCase();
    if (["0", "false", "no", "off", ""].includes(t)) return false;
    if (t === "true") return 1;
    const n = Number(t);
    return Number.isInteger(n) && n > 0 ? n : 1;
  })
});
function loadConfig(env = process.env) {
  const r = envSchema.safeParse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== void 0 && v.trim() !== "")));
  if (!r.success) {
    const lines = r.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Konfigurasi .env tidak valid:
${lines}`);
  }
  return r.data;
}
var isProduction = (c) => c.NODE_ENV === "production";
function uploadDir(c) {
  if (c.UPLOAD_DIR) return resolve(c.UPLOAD_DIR);
  return isProduction(c) ? join(homedir(), "ventra-data", "uploads") : resolve("data", "uploads");
}
var maxUploadBytes = (c) => c.MAX_UPLOAD_MB * 1024 * 1024;
function llmConfigured(c) {
  if (!c.LLM_TEXT_MODEL) return false;
  return c.LLM_PROVIDER === "gemini" && !!c.GEMINI_API_KEY || c.LLM_PROVIDER === "anthropic" && !!c.ANTHROPIC_API_KEY;
}
function searchConfigured(c) {
  return c.SEARCH_PROVIDER === "tavily" && !!c.TAVILY_API_KEY || c.SEARCH_PROVIDER === "brave" && !!c.BRAVE_SEARCH_API_KEY;
}
function missingProviders(c) {
  const miss = [];
  if (!llmConfigured(c)) miss.push("llm (set LLM_PROVIDER=gemini, GEMINI_API_KEY and LLM_TEXT_MODEL)");
  if (!searchConfigured(c)) miss.push("search (set SEARCH_PROVIDER=tavily and TAVILY_API_KEY)");
  return miss;
}

// src/db/client.ts
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";

// src/db/migrations/0001_init.ts
var init_default = `
CREATE TABLE IF NOT EXISTS users (
  id varchar(32) NOT NULL,
  email varchar(254) NOT NULL,
  pw_hash varchar(255) NULL,
  plan varchar(16) NOT NULL DEFAULT 'free',
  is_guest tinyint(1) NOT NULL DEFAULT 0,
  role varchar(16) NOT NULL DEFAULT 'user',
  name varchar(80) NULL,
  goal varchar(16) NULL,
  email_verified tinyint(1) NOT NULL DEFAULT 0,
  verify_hash char(64) NULL,
  verify_expires datetime(3) NULL,
  verify_sent_at datetime(3) NULL,
  reset_hash char(64) NULL,
  reset_expires datetime(3) NULL,
  reset_sent_at datetime(3) NULL,
  created_at datetime(3) NOT NULL,
  onboarded_at datetime(3) NULL,
  last_login_at datetime(3) NULL,
  created_ip varchar(64) NULL,
  last_ip varchar(64) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY users_email (email),
  KEY users_verify_hash (verify_hash),
  KEY users_reset_hash (reset_hash),
  KEY users_guest_ip (is_guest, created_ip, created_at),
  KEY users_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash char(64) NOT NULL,
  user_id varchar(32) NOT NULL,
  created_at datetime(3) NOT NULL,
  expires_at datetime(3) NOT NULL,
  PRIMARY KEY (token_hash),
  KEY sessions_user (user_id),
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS missions (
  id varchar(32) NOT NULL,
  owner varchar(32) NOT NULL,
  type varchar(32) NOT NULL,
  status varchar(32) NOT NULL,
  input longtext NOT NULL,
  failure_reason text NULL,
  question longtext NULL,
  created_at datetime(3) NOT NULL,
  updated_at datetime(3) NOT NULL,
  started_at datetime(3) NULL,
  PRIMARY KEY (id),
  KEY missions_owner_created (owner, created_at),
  KEY missions_owner_started (owner, started_at),
  KEY missions_status (status),
  CONSTRAINT missions_owner_fk FOREIGN KEY (owner) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS events (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  mission_id varchar(32) NOT NULL,
  type varchar(64) NOT NULL,
  at datetime(3) NOT NULL,
  payload longtext NOT NULL,
  PRIMARY KEY (id),
  KEY events_mission (mission_id, id),
  CONSTRAINT events_mission_fk FOREIGN KEY (mission_id) REFERENCES missions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS evidence (
  seq bigint unsigned NOT NULL AUTO_INCREMENT,
  mission_id varchar(32) NOT NULL,
  id varchar(64) NOT NULL,
  data longtext NOT NULL,
  PRIMARY KEY (seq),
  UNIQUE KEY evidence_mission_id (mission_id, id),
  CONSTRAINT evidence_mission_fk FOREIGN KEY (mission_id) REFERENCES missions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reports (
  mission_id varchar(32) NOT NULL,
  content longtext NOT NULL,
  validation longtext NOT NULL,
  created_at datetime(3) NOT NULL,
  PRIMARY KEY (mission_id),
  CONSTRAINT reports_mission_fk FOREIGN KEY (mission_id) REFERENCES missions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  at datetime(3) NOT NULL,
  actor_id varchar(32) NULL,
  actor_email varchar(254) NULL,
  action varchar(64) NOT NULL,
  target_id varchar(32) NULL,
  target_email varchar(254) NULL,
  detail longtext NULL,
  ip varchar(64) NULL,
  PRIMARY KEY (id),
  KEY audit_action (action),
  KEY audit_at (at),
  KEY audit_actor (actor_id),
  KEY audit_target (target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS error_log (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  at datetime(3) NOT NULL,
  source varchar(32) NOT NULL,
  mission_id varchar(32) NULL,
  user_id varchar(32) NULL,
  message varchar(500) NOT NULL,
  PRIMARY KEY (id),
  KEY error_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ip_blocks (
  ip varchar(64) NOT NULL,
  reason varchar(200) NULL,
  created_at datetime(3) NOT NULL,
  created_by varchar(254) NULL,
  PRIMARY KEY (ip)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS uploads (
  id varchar(32) NOT NULL,
  owner varchar(32) NOT NULL,
  path varchar(512) NOT NULL,
  mime varchar(32) NOT NULL,
  bytes int unsigned NOT NULL,
  sha256 char(64) NOT NULL,
  created_at datetime(3) NOT NULL,
  expires_at datetime(3) NOT NULL,
  PRIMARY KEY (id),
  KEY uploads_owner (owner),
  KEY uploads_expires (expires_at),
  CONSTRAINT uploads_owner_fk FOREIGN KEY (owner) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

// src/db/migrations/0002_mission_queue.ts
var mission_queue_default = `
ALTER TABLE missions
  ADD COLUMN run_attempts int NOT NULL DEFAULT 0,
  ADD COLUMN lease_owner varchar(32) NULL,
  ADD COLUMN lease_until datetime(3) NULL,
  ADD KEY missions_queue (status, lease_until);
`;

// src/db/migrations/0003_user_lang.ts
var user_lang_default = `
ALTER TABLE users
  ADD COLUMN lang varchar(2) NULL;
`;

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  allTables: () => allTables,
  auditLog: () => auditLog,
  errorLog: () => errorLog,
  events: () => events,
  evidence: () => evidence,
  ipBlocks: () => ipBlocks,
  missions: () => missions,
  reports: () => reports,
  sessions: () => sessions,
  uploads: () => uploads,
  users: () => users
});
import { bigint, boolean, char, customType, datetime, int as int2, mysqlTable, text, varchar } from "drizzle-orm/mysql-core";
var ts = (name) => datetime(name, { mode: "date", fsp: 3 });
var jsonText = (name) => customType({
  dataType: () => "longtext",
  toDriver: (v) => JSON.stringify(v),
  fromDriver: (v) => JSON.parse(v)
})(name);
var users = mysqlTable("users", {
  id: varchar("id", { length: 32 }).primaryKey(),
  email: varchar("email", { length: 254 }).notNull(),
  pwHash: varchar("pw_hash", { length: 255 }),
  plan: varchar("plan", { length: 16 }).notNull().default("free"),
  isGuest: boolean("is_guest").notNull().default(false),
  role: varchar("role", { length: 16 }).notNull().default("user"),
  name: varchar("name", { length: 80 }),
  goal: varchar("goal", { length: 16 }),
  emailVerified: boolean("email_verified").notNull().default(false),
  verifyHash: char("verify_hash", { length: 64 }),
  verifyExpires: ts("verify_expires"),
  verifySentAt: ts("verify_sent_at"),
  resetHash: char("reset_hash", { length: 64 }),
  resetExpires: ts("reset_expires"),
  resetSentAt: ts("reset_sent_at"),
  createdAt: ts("created_at").notNull(),
  onboardedAt: ts("onboarded_at"),
  lastLoginAt: ts("last_login_at"),
  createdIp: varchar("created_ip", { length: 64 }),
  lastIp: varchar("last_ip", { length: 64 }),
  lang: varchar("lang", { length: 2 })
});
var sessions = mysqlTable("sessions", {
  tokenHash: char("token_hash", { length: 64 }).primaryKey(),
  userId: varchar("user_id", { length: 32 }).notNull(),
  createdAt: ts("created_at").notNull(),
  expiresAt: ts("expires_at").notNull()
});
var missions = mysqlTable("missions", {
  id: varchar("id", { length: 32 }).primaryKey(),
  owner: varchar("owner", { length: 32 }).notNull(),
  type: varchar("type", { length: 32 }).notNull(),
  status: varchar("status", { length: 32 }).notNull(),
  input: jsonText("input").notNull(),
  failureReason: text("failure_reason"),
  question: jsonText("question"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  startedAt: ts("started_at"),
  runAttempts: int2("run_attempts").notNull().default(0),
  leaseOwner: varchar("lease_owner", { length: 32 }),
  leaseUntil: ts("lease_until")
});
var events = mysqlTable("events", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  missionId: varchar("mission_id", { length: 32 }).notNull(),
  type: varchar("type", { length: 64 }).notNull(),
  at: ts("at").notNull(),
  payload: jsonText("payload").notNull()
});
var evidence = mysqlTable("evidence", {
  seq: bigint("seq", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  missionId: varchar("mission_id", { length: 32 }).notNull(),
  id: varchar("id", { length: 64 }).notNull(),
  data: jsonText("data").notNull()
});
var reports = mysqlTable("reports", {
  missionId: varchar("mission_id", { length: 32 }).primaryKey(),
  content: jsonText("content").notNull(),
  validation: jsonText("validation").notNull(),
  createdAt: ts("created_at").notNull()
});
var auditLog = mysqlTable("audit_log", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  at: ts("at").notNull(),
  actorId: varchar("actor_id", { length: 32 }),
  actorEmail: varchar("actor_email", { length: 254 }),
  action: varchar("action", { length: 64 }).notNull(),
  targetId: varchar("target_id", { length: 32 }),
  targetEmail: varchar("target_email", { length: 254 }),
  detail: jsonText("detail"),
  ip: varchar("ip", { length: 64 })
});
var errorLog = mysqlTable("error_log", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  at: ts("at").notNull(),
  source: varchar("source", { length: 32 }).notNull(),
  missionId: varchar("mission_id", { length: 32 }),
  userId: varchar("user_id", { length: 32 }),
  message: varchar("message", { length: 500 }).notNull()
});
var ipBlocks = mysqlTable("ip_blocks", {
  ip: varchar("ip", { length: 64 }).primaryKey(),
  reason: varchar("reason", { length: 200 }),
  createdAt: ts("created_at").notNull(),
  createdBy: varchar("created_by", { length: 254 })
});
var uploads = mysqlTable("uploads", {
  id: varchar("id", { length: 32 }).primaryKey(),
  owner: varchar("owner", { length: 32 }).notNull(),
  path: varchar("path", { length: 512 }).notNull(),
  mime: varchar("mime", { length: 32 }).notNull(),
  bytes: int2("bytes", { unsigned: true }).notNull(),
  sha256: char("sha256", { length: 64 }).notNull(),
  createdAt: ts("created_at").notNull(),
  expiresAt: ts("expires_at").notNull()
});
var allTables = { users, sessions, missions, events, evidence, reports, auditLog, errorLog, ipBlocks, uploads };

// src/db/client.ts
var MIGRATIONS = [
  { id: "0001_init", sql: init_default },
  { id: "0002_mission_queue", sql: mission_queue_default },
  { id: "0003_user_lang", sql: user_lang_default }
];
function createPool(url, size) {
  return mysql.createPool({
    uri: url,
    connectionLimit: size,
    maxIdle: size,
    idleTimeout: 6e4,
    // UTC everywhere: the app reads and writes UTC, whatever the server's time zone is
    timezone: "Z",
    charset: "utf8mb4_unicode_ci",
    enableKeepAlive: true,
    connectTimeout: 1e4
  });
}
function createDb(pool) {
  return drizzle({ client: pool, schema: schema_exports, mode: "default" });
}
function splitStatements(sql) {
  return sql.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
}
async function migrate(pool) {
  const conn = await pool.getConnection();
  const applied = [];
  try {
    const [lock] = await conn.query("SELECT GET_LOCK('ventra_migrate', 60) AS ok");
    if (lock[0]?.ok !== 1) throw new Error("Tidak bisa mengunci migrasi (proses lain sedang migrasi).");
    try {
      await conn.query(
        "CREATE TABLE IF NOT EXISTS schema_migrations (id varchar(64) NOT NULL, applied_at datetime(3) NOT NULL, PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
      );
      const [rows] = await conn.query("SELECT id FROM schema_migrations");
      const done = new Set(rows.map((r) => r.id));
      for (const m of MIGRATIONS) {
        if (done.has(m.id)) continue;
        for (const stmt of splitStatements(m.sql)) await conn.query(stmt);
        await conn.query("INSERT INTO schema_migrations (id, applied_at) VALUES (?, UTC_TIMESTAMP(3))", [m.id]);
        applied.push(m.id);
      }
    } finally {
      await conn.query("SELECT RELEASE_LOCK('ventra_migrate')");
    }
  } finally {
    conn.release();
  }
  return applied;
}
var DbLifecycle = class {
  constructor(pool, log = () => {
  }, retryMs = 3e4) {
    this.pool = pool;
    this.log = log;
    this.retryMs = retryMs;
    this.status = pool ? "connecting" : "not_configured";
  }
  pool;
  log;
  retryMs;
  status;
  lastError = null;
  /** Runs once, the first time the database becomes ready (admin roles, cleanup). */
  onReady = null;
  readyRan = false;
  timer = null;
  /** Resolves after the first attempt; keeps retrying in the background on failure. */
  async start() {
    if (!this.pool) return;
    try {
      const applied = await migrate(this.pool);
      if (applied.length) this.log(`migrasi database diterapkan: ${applied.join(", ")}`);
      this.status = "ready";
      this.lastError = null;
    } catch (e) {
      this.fail(e);
      return;
    }
    if (this.onReady && !this.readyRan) {
      this.readyRan = true;
      try {
        await this.onReady();
      } catch (e) {
        this.log(`persiapan setelah database siap gagal: ${e.message}`);
      }
    }
  }
  fail(e) {
    this.status = "error";
    this.lastError = describeDbError(e);
    this.log(`database belum bisa dipakai: ${this.lastError}. Dicoba lagi dalam ${this.retryMs / 1e3} detik.`);
    this.timer = setTimeout(() => void this.start(), this.retryMs);
    this.timer.unref();
  }
  async close() {
    if (this.timer) clearTimeout(this.timer);
    await this.pool?.end();
  }
};
function describeDbError(e) {
  const err = e;
  const known = {
    ECONNREFUSED: "server database menolak koneksi (periksa host/port di DATABASE_URL)",
    ENOTFOUND: "host database tidak ditemukan (periksa DATABASE_URL)",
    ETIMEDOUT: "koneksi ke database timeout",
    ER_ACCESS_DENIED_ERROR: "user/password database salah",
    ER_BAD_DB_ERROR: "nama database tidak ada",
    ER_DBACCESS_DENIED_ERROR: "user tidak punya akses ke database ini",
    ER_TOO_MANY_USER_CONNECTIONS: "terlalu banyak koneksi (kecilkan DB_POOL_SIZE)"
  };
  return err.code && known[err.code] || err.code || "kesalahan tidak dikenal";
}

export {
  __export,
  loadDotenv,
  loadConfig,
  isProduction,
  uploadDir,
  maxUploadBytes,
  llmConfigured,
  searchConfigured,
  missingProviders,
  users,
  sessions,
  missions,
  events,
  evidence,
  reports,
  auditLog,
  errorLog,
  ipBlocks,
  uploads,
  createPool,
  createDb,
  migrate,
  DbLifecycle
};
//# sourceMappingURL=chunk-X7QUGUQB.js.map