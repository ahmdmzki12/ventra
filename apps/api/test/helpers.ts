import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { sql } from "drizzle-orm";
import type { Pool } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig, type Config } from "../src/config/env.js";
import { createDb, createPool, migrate, type Db } from "../src/db/client.js";
import { DevMailer, type Mailer } from "../src/lib/mailer.js";
import type { TokenPost } from "../src/modules/auth/oauth.js";
import type { Pipelines } from "../src/pipeline/runner.js";
import type { Providers } from "../src/providers/index.js";
import { buildServices, type Services } from "../src/services.js";

export const TABLES = ["sessions", "events", "evidence", "reports", "missions", "uploads", "audit_log", "error_log", "ip_blocks", "users"];

let pool: Pool | null = null;

/** One pool per test file; the schema is migrated once and every table is emptied before each test. */
export function useTestDb(): { pool: () => Pool; db: () => Db } {
  beforeAll(async () => {
    pool = createPool(process.env.TEST_DATABASE_URL!, 4);
    try {
      await migrate(pool);
    } catch (e) {
      throw new Error(
        `Database tes tidak tersedia (${(e as { code?: string }).code ?? e}). Jalankan dulu: npm run db:test  (butuh Docker)`,
      );
    }
  });
  beforeEach(async () => {
    const db = createDb(pool!);
    await db.execute(sql.raw("SET FOREIGN_KEY_CHECKS = 0"));
    for (const t of TABLES) await db.execute(sql.raw(`DELETE FROM ${t}`));
    await db.execute(sql.raw("SET FOREIGN_KEY_CHECKS = 1"));
  });
  afterAll(async () => {
    await pool?.end();
    pool = null;
  });
  return { pool: () => pool!, db: () => createDb(pool!) };
}

export interface TestApp {
  app: FastifyInstance;
  s: Services;
  mailer: DevMailer;
  config: Config;
  client: Client;
  uploadDir: string;
}

/** Builds the real app on the test database. `env` overrides settings like the .env file would. */
export async function makeApp(
  env: Record<string, string> = {},
  o: { mailer?: Mailer; oauthPost?: TokenPost; providers?: Providers; pipelines?: Pipelines } = {},
): Promise<TestApp> {
  const uploadDir = mkdtempSync(join(tmpdir(), "ventra-up-"));
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    EMAIL_DNS_CHECK: "0",
    GUEST_PER_IP_DAYS: "0",
    UPLOAD_DIR: uploadDir,
    ...env,
  });
  const mailer = new DevMailer(false);
  const s = buildServices({
    config,
    mailer: o.mailer ?? mailer,
    oauthPost: o.oauthPost,
    providers: o.providers,
    pipelines: o.pipelines,
    log: () => {},
  });
  await s.dbState.start();
  if (s.dbState.status !== "ready") throw new Error(`database tes belum siap: ${s.dbState.lastError}`);
  const app = await buildApp({ config, services: s, webDir: null });
  const t: TestApp = { app, s, mailer, config, client: new Client(app), uploadDir };
  afterAll(async () => {
    await s.queue.stop();
    await app.close();
    await s.dbState.close();
  });
  return t;
}

export interface Res {
  status: number;
  body: any;
  text: string;
  headers: LightMyRequestResponse["headers"];
  cookies: Record<string, string>;
  location: string | undefined;
}

/** Like a browser: remembers cookies between requests (clearCookies() = a fresh browser). */
export class Client {
  jar = new Map<string, string>();
  constructor(private readonly app: FastifyInstance) {}

  clearCookies() {
    this.jar.clear();
  }

  async req(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    o: { json?: unknown; body?: Buffer | string; headers?: Record<string, string>; noCookies?: boolean } = {},
  ): Promise<Res> {
    const headers: Record<string, string> = { ...(o.headers ?? {}) };
    if (!o.noCookies && this.jar.size && !headers.cookie) headers.cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join("; ");
    let payload: Buffer | string | undefined = o.body;
    if (o.json !== undefined) {
      payload = JSON.stringify(o.json);
      headers["content-type"] ??= "application/json";
    }
    const r = await this.app.inject({ method, url, headers, payload });
    const cookies: Record<string, string> = {};
    for (const c of r.cookies as { name: string; value: string; maxAge?: number; expires?: Date }[]) {
      cookies[c.name] = c.value;
      const gone = c.value === "" || c.maxAge === 0 || (c.expires && c.expires.getTime() < Date.now());
      if (gone) this.jar.delete(c.name);
      else this.jar.set(c.name, c.value);
    }
    let body: unknown = undefined;
    try {
      body = r.json();
    } catch {
      /* not JSON */
    }
    return { status: r.statusCode, body, text: r.body, headers: r.headers, cookies, location: r.headers.location as string | undefined };
  }

  get = (url: string, o?: Parameters<Client["req"]>[2]) => this.req("GET", url, o);
  post = (url: string, json?: unknown, headers?: Record<string, string>) => this.req("POST", url, { json, headers });
}

export const H = { "x-ventra": "1" };

/** Token from the newest verification email captured for this address. */
export function verifyToken(mailer: DevMailer, email: string): string {
  const m = mailer.outbox.filter((x) => x.to === email).at(-1);
  if (!m) throw new Error("no verification email captured");
  const tok = /\/verify\/([A-Za-z0-9_-]+)/.exec(m.text)?.[1];
  if (!tok) throw new Error("no verification link in the email");
  return tok;
}

export function resetToken(mailer: DevMailer, email: string): string {
  const m = mailer.outbox.filter((x) => x.to === email && x.text.includes("/reset/")).at(-1);
  if (!m) throw new Error("no reset email captured");
  return /\/reset\/([A-Za-z0-9_-]+)/.exec(m.text)![1]!;
}

/** Registers (and verifies) an account; returns a Bearer header like the Python tests did. */
export async function register(t: TestApp, email = "alice@example.com", verify = true, password = "supersecret1"): Promise<Record<string, string>> {
  const r = await t.client.post("/api/v1/auth/register", { email, password });
  if (r.status !== 201) throw new Error(`register ${email}: ${r.status} ${r.text}`);
  if ("token" in r.body) throw new Error("session token must be cookie-only");
  if (verify) {
    const v = await t.client.post("/api/v1/auth/verify", { token: verifyToken(t.mailer, email.trim().toLowerCase()) });
    if (v.status !== 200) throw new Error(`verify ${email}: ${v.status} ${v.text}`);
  }
  return { authorization: `Bearer ${r.cookies.ventra_session}` };
}
