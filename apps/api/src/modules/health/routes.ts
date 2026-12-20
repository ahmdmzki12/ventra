import type { FastifyInstance } from "fastify";
import type { Health } from "@ventra/shared";
import { missingProviders, type Config } from "../../config/env.js";
import type { DbLifecycle } from "../../db/client.js";

declare const __BUILD_TIME__: string | undefined;
/** "0.2.1+<build time UTC>": the build stamp shows from outside which deploy is live. */
export const VERSION = "0.2.1" + (typeof __BUILD_TIME__ === "string" ? "+" + __BUILD_TIME__ : "");

export async function healthRoutes(app: FastifyInstance, opts: { config: Config; dbState: DbLifecycle | null }): Promise<void> {
  // public, cacheable settings the web app needs at start (no secrets)
  app.get("/api/v1/site", async (_req, reply) => {
    reply.header("Cache-Control", "public, max-age=300");
    return { cf_analytics_token: opts.config.CF_ANALYTICS_TOKEN || null };
  });

  app.get("/health", async (): Promise<Health> => {
    const database = opts.dbState?.status ?? "not_configured";
    return {
      status: database === "ready" ? "ok" : "degraded",
      version: VERSION,
      database,
      providers_missing: opts.config.NODE_ENV === "production" ? null : missingProviders(opts.config),
    };
  });
}
