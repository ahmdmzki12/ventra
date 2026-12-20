import { drizzle, type MySql2Database } from "drizzle-orm/mysql2";
import mysql, { type Pool } from "mysql2/promise";
import init from "./migrations/0001_init.js";
import missionQueue from "./migrations/0002_mission_queue.js";
import userLang from "./migrations/0003_user_lang.js";
import * as schema from "./schema.js";

export type Db = MySql2Database<typeof schema>;

/** Migrations in the order they run. Add new files at the end; never edit one that has shipped. */
export const MIGRATIONS: { id: string; sql: string }[] = [
  { id: "0001_init", sql: init },
  { id: "0002_mission_queue", sql: missionQueue },
  { id: "0003_user_lang", sql: userLang },
];

export function createPool(url: string, size: number): Pool {
  return mysql.createPool({
    uri: url,
    connectionLimit: size,
    maxIdle: size,
    idleTimeout: 60_000,
    // UTC everywhere: the app reads and writes UTC, whatever the server's time zone is
    timezone: "Z",
    charset: "utf8mb4_unicode_ci",
    enableKeepAlive: true,
    connectTimeout: 10_000,
  });
}

export function createDb(pool: Pool): Db {
  return drizzle({ client: pool, schema, mode: "default" });
}

export function splitStatements(sql: string): string[] {
  return sql
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Applies pending migrations once. A named lock stops two processes (e.g. during a redeploy) from migrating together. */
export async function migrate(pool: Pool): Promise<string[]> {
  const conn = await pool.getConnection();
  const applied: string[] = [];
  try {
    const [lock] = await conn.query("SELECT GET_LOCK('ventra_migrate', 60) AS ok");
    if ((lock as { ok: number }[])[0]?.ok !== 1) throw new Error("Tidak bisa mengunci migrasi (proses lain sedang migrasi).");
    try {
      await conn.query(
        "CREATE TABLE IF NOT EXISTS schema_migrations (id varchar(64) NOT NULL, applied_at datetime(3) NOT NULL, PRIMARY KEY (id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
      );
      const [rows] = await conn.query("SELECT id FROM schema_migrations");
      const done = new Set((rows as { id: string }[]).map((r) => r.id));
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

export type DbStatus = "not_configured" | "connecting" | "ready" | "error";

/**
 * The server starts even when the database is missing or down, so /health can say what is wrong
 * (a crash loop on shared hosting only shows a bare 503). API calls answer 503 until the status is "ready".
 */
export class DbLifecycle {
  status: DbStatus;
  lastError: string | null = null;
  /** Runs once, the first time the database becomes ready (admin roles, cleanup). */
  onReady: (() => Promise<void>) | null = null;
  private readyRan = false;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly pool: Pool | null,
    private readonly log: (msg: string) => void = () => {},
    private readonly retryMs = 30_000,
  ) {
    this.status = pool ? "connecting" : "not_configured";
  }

  /** Resolves after the first attempt; keeps retrying in the background on failure. */
  async start(): Promise<void> {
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
        this.log(`persiapan setelah database siap gagal: ${(e as Error).message}`);
      }
    }
  }

  private fail(e: unknown): void {
    this.status = "error";
    this.lastError = describeDbError(e);
    this.log(`database belum bisa dipakai: ${this.lastError}. Dicoba lagi dalam ${this.retryMs / 1000} detik.`);
    this.timer = setTimeout(() => void this.start(), this.retryMs);
    this.timer.unref();
  }

  async close(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    await this.pool?.end();
  }
}

/** A short reason without secrets (never the connection string). */
export function describeDbError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  const known: Record<string, string> = {
    ECONNREFUSED: "server database menolak koneksi (periksa host/port di DATABASE_URL)",
    ENOTFOUND: "host database tidak ditemukan (periksa DATABASE_URL)",
    ETIMEDOUT: "koneksi ke database timeout",
    ER_ACCESS_DENIED_ERROR: "user/password database salah",
    ER_BAD_DB_ERROR: "nama database tidak ada",
    ER_DBACCESS_DENIED_ERROR: "user tidak punya akses ke database ini",
    ER_TOO_MANY_USER_CONNECTIONS: "terlalu banyak koneksi (kecilkan DB_POOL_SIZE)",
  };
  return (err.code && known[err.code]) || err.code || "kesalahan tidak dikenal";
}
