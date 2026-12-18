import { rm } from "node:fs/promises";
import type { FastifyRequest } from "fastify";
import type { Config } from "./config/env.js";
import { createDb, createPool, DbLifecycle } from "./db/client.js";
import { Repo, type ActorRef } from "./db/repo.js";
import { Limiter } from "./lib/rate-limit.js";
import { buildMailer, type Mailer } from "./lib/mailer.js";
import { OAuthFlows, type TokenPost } from "./modules/auth/oauth.js";
import { PIPELINES } from "./missions/index.js";
import { MissionQueue, type Pipelines } from "./pipeline/runner.js";
import { buildProviders, type Providers } from "./providers/index.js";

/** Everything a route needs, built once at startup (tests build their own with fakes). */
export interface Services {
  config: Config;
  repo: Repo;
  dbState: DbLifecycle;
  mailer: Mailer;
  oauth: OAuthFlows;
  /** login, forgot-password and password-change failures (5 per 15 minutes per key) */
  limiter: Limiter;
  /** sign-ups per IP per hour */
  registerLimiter: Limiter;
  /** LLM, search, page fetcher and reader (null when not configured) */
  providers: Providers;
  queue: MissionQueue;
  log: (msg: string) => void;
  audit(action: string, req: FastifyRequest | null, actor: ActorRef | null, target?: ActorRef | null, detail?: Record<string, unknown>): Promise<void>;
}

export interface ServiceOptions {
  config: Config;
  mailer?: Mailer;
  oauthPost?: TokenPost;
  providers?: Providers;
  pipelines?: Pipelines;
  log?: (msg: string) => void;
}

export function buildServices(o: ServiceOptions): Services {
  const { config } = o;
  const log = o.log ?? ((m: string) => console.log(`[ventra] ${m}`));
  const pool = config.DATABASE_URL ? createPool(config.DATABASE_URL, config.DB_POOL_SIZE) : null;
  // Without DATABASE_URL the pool below is never queried: every API call answers 503 first (see app.ts).
  const repo = new Repo(createDb(pool ?? createPool("mysql://unused@127.0.0.1:1/unused", 1)));
  const dbState = new DbLifecycle(pool, log);
  const providers = o.providers ?? buildProviders(config);
  const queue = new MissionQueue({ repo, config, providers, pipelines: o.pipelines ?? PIPELINES, log: (m) => s.log(m) });
  const s: Services = {
    config,
    repo,
    dbState,
    mailer: o.mailer ?? buildMailer(config),
    oauth: new OAuthFlows(config, o.oauthPost),
    limiter: new Limiter(5, 15 * 60_000),
    registerLimiter: new Limiter(Math.max(1, config.REGISTER_PER_HOUR), 3_600_000),
    providers,
    queue,
    log,
    async audit(action, req, actor, target = null, detail = {}) {
      const clean = Object.fromEntries(Object.entries(detail).filter(([, v]) => v !== undefined && v !== null));
      try {
        await repo.audit(action, actor, target, clean, req ? req.ip : null);
      } catch (e) {
        log(`audit gagal ditulis (${action}): ${(e as Error).message}`);
      }
    },
  };
  return s;
}

/** Retention and housekeeping: expired uploads (file + row) and expired sessions. Runs at start and every 6 hours. */
export async function runMaintenance(s: Services): Promise<void> {
  for (const u of await s.repo.expiredUploads()) {
    await rm(u.path, { force: true });
    await s.repo.deleteUploadRow(u.id);
  }
  await s.repo.deleteExpiredSessions();
}

/** Called once the database is ready (at start, or later after a retry). */
export async function onDatabaseReady(s: Services): Promise<void> {
  const { granted, revoked } = await s.repo.syncAdmins(s.config.ADMIN_EMAILS);
  for (const u of granted) await s.audit("admin.role_granted", null, { email: "ADMIN_EMAILS" }, u);
  for (const u of revoked) await s.audit("admin.role_revoked", null, { email: "ADMIN_EMAILS" }, u);
  await runMaintenance(s);
  // Missions interrupted by a restart are picked up again; queued ones start
  s.queue.start();
}
