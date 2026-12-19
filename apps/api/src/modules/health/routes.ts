import type { FastifyInstance } from "fastify";
import type { Health } from "@ventra/shared";
import { missingProviders, type Config } from "../../config/env.js";
import type { DbLifecycle } from "../../db/client.js";

export const VERSION = "0.2.0";

export async function healthRoutes(app: FastifyInstance, opts: { config: Config; dbState: DbLifecycle | null }): Promise<void> {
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
