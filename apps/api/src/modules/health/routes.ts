import type { FastifyInstance } from "fastify";
import type { Health } from "@ventra/shared";
import { missingProviders, type Config } from "../../config/env.js";

export async function healthRoutes(app: FastifyInstance, opts: { config: Config }): Promise<void> {
  app.get("/health", async (): Promise<Health> => ({
    status: "ok",
    version: "0.1.0",
    providers_missing: opts.config.NODE_ENV === "production" ? null : missingProviders(opts.config),
  }));
}
