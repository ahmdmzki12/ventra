import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import type { Config } from "./config/env.js";
import { ApiError } from "./lib/errors.js";
import { securityHeaders } from "./lib/security-headers.js";
import { healthRoutes } from "./modules/health/routes.js";

export interface BuildOptions {
  config: Config;
  /** Folder with the built React app (apps/web/dist). null = do not serve the web app (tests). */
  webDir?: string | null;
  logger?: boolean;
}

/** apps/web/dist, found from the bundle (apps/api/dist) or from the sources (apps/api/src). */
export function defaultWebDir(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const c of [resolve(here, "../../web/dist"), resolve(here, "../web/dist"), resolve(process.cwd(), "apps/web/dist")]) {
    if (existsSync(resolve(c, "index.html"))) return c;
  }
  return null;
}

export async function buildApp(opts: BuildOptions): Promise<FastifyInstance> {
  const { config } = opts;
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: config.TRUST_PROXY,
    bodyLimit: (config.MAX_UPLOAD_MB + 1) * 1024 * 1024,
  });

  securityHeaders(app);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ApiError) return reply.status(err.status).send(err.body());
    if ((err as { validation?: unknown }).validation) {
      return reply.status(422).send(new ApiError("INVALID_INPUT", "Data yang dikirim tidak valid.", 422).body());
    }
    app.log.error(err);
    return reply.status(500).send(new ApiError("INTERNAL", "Terjadi kesalahan internal.", 500).body());
  });

  await app.register(healthRoutes, { config });
  // Fase 2+: auth, account, uploads, missions, actions, admin are registered here under /api/v1

  const webDir = opts.webDir === undefined ? defaultWebDir() : opts.webDir;
  if (webDir) {
    await app.register(fastifyStatic, { root: webDir, wildcard: false, cacheControl: false });
    // React Router handles every other non-API path: answer with index.html
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !req.url.startsWith("/api/")) return reply.type("text/html").sendFile("index.html");
      return reply.status(404).send(new ApiError("NOT_FOUND", "Tidak ditemukan.", 404).body());
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.status(404).send(new ApiError("NOT_FOUND", "Tidak ditemukan.", 404).body()));
  }

  return app;
}
