import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fastifyCookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import type { Config } from "./config/env.js";
import { ApiError } from "./lib/errors.js";
import { requestLang, tx, withLang } from "./lib/i18n.js";
import { securityHeaders } from "./lib/security-headers.js";
import { accountRoutes } from "./modules/account/routes.js";
import { authRoutes } from "./modules/auth/routes.js";
import { healthRoutes } from "./modules/health/routes.js";
import { uploadRoutes } from "./modules/uploads/routes.js";
import type { Services } from "./services.js";
import { missionRoutes } from "./modules/missions/routes.js";
import { adminRoutes } from "./modules/admin/routes.js";

export interface BuildOptions {
  config: Config;
  /** null = only /health and the web app (used by tests that need no database). */
  services: Services | null;
  /** Folder with the built React app (apps/web/dist). null = do not serve the web app. */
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

const DB_MESSAGES: Record<string, string> = {
  not_configured: "Database belum diatur di server (DATABASE_URL).",
  connecting: "Server sedang menyiapkan database. Coba lagi sebentar lagi.",
  error: "Database sedang tidak bisa dihubungi. Coba lagi sebentar lagi.",
};

/** Every API route uses the database except the public site settings. */
const needsDb = (url: string) => url.startsWith("/api/") && !url.startsWith("/api/v1/site");

export async function buildApp(opts: BuildOptions): Promise<FastifyInstance> {
  const { config, services } = opts;
  const app = Fastify({
    logger: opts.logger ?? false,
    // Trust only the proxies in front of us (count from the right of X-Forwarded-For), never what the client wrote itself
    trustProxy: config.TRUST_PROXY === false ? false : (_addr: string, hop: number) => hop < (config.TRUST_PROXY as number),
    bodyLimit: 1024 * 1024, // JSON bodies; uploads have their own limit
  });

  securityHeaders(app, { analytics: !!config.CF_ANALYTICS_TOKEN });

  // every request runs in its language (header, cookie, Accept-Language): error messages and emails follow it.
  // Callback style: the rest of the request is called from inside withLang, so its awaits inherit the language.
  app.addHook("onRequest", (req, _reply, done) => {
    const m = /(?:^|;\s*)ventra_lang=(id|en)\b/.exec(String(req.headers.cookie ?? ""));
    withLang(requestLang(req.headers, { ventra_lang: m?.[1] }), done);
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ApiError) return reply.status(err.status).send(err.body());
    const e = err as { validation?: unknown; statusCode?: number; code?: string };
    if (e.validation) return reply.status(422).send(new ApiError("INVALID_INPUT", tx("Data yang dikirim tidak valid.", "The data sent is not valid."), 422).body());
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      // body too large, broken JSON, unsupported content type, ...
      return reply.status(e.statusCode).send(new ApiError("INVALID_INPUT", tx("Permintaan tidak valid.", "Invalid request."), e.statusCode, { reason: e.code }).body());
    }
    app.log.error(err);
    services?.repo.logError("server", `${e.code ?? "error"}: ${(err as Error).message ?? ""}`).catch(() => {});
    return reply.status(500).send(new ApiError("INTERNAL", tx("Terjadi kesalahan internal.", "An internal error occurred."), 500).body());
  });

  await app.register(healthRoutes, { config, dbState: services?.dbState ?? null });

  if (services) {
    await app.register(fastifyCookie);
    // Apple's OAuth callback is a form POST
    app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string", bodyLimit: 20_000 }, (_req, body, done) =>
      done(null, Object.fromEntries(new URLSearchParams(String(body)))),
    );
    // Until the database is ready every API call answers 503 with the reason (the page and /health keep working).
    app.addHook("onRequest", async (req) => {
      if (needsDb(req.url) && services.dbState.status !== "ready") {
        throw new ApiError("DB_UNAVAILABLE", DB_MESSAGES[services.dbState.status] ?? DB_MESSAGES.error!, 503, {
          database: services.dbState.status,
        });
      }
    });
    await app.register(authRoutes, { services });
    await app.register(accountRoutes, { services });
    await app.register(uploadRoutes, { services });
    await app.register(missionRoutes, { services });
    await app.register(adminRoutes, { services });
  } else {
    app.addHook("onRequest", async (req) => {
      if (needsDb(req.url)) throw new ApiError("DB_UNAVAILABLE", DB_MESSAGES.not_configured!, 503);
    });
  }

  const webDir = opts.webDir === undefined ? defaultWebDir() : opts.webDir;
  if (webDir) {
    await app.register(fastifyStatic, { root: webDir, wildcard: false, cacheControl: false });
    // React Router handles every other non-API path: answer with index.html
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !req.url.startsWith("/api/")) return reply.type("text/html").sendFile("index.html");
      return reply.status(404).send(new ApiError("NOT_FOUND", tx("Tidak ditemukan.", "Not found."), 404).body());
    });
  } else {
    app.setNotFoundHandler((req, reply) => {
      // Development without a web build: pages (e.g. /verify/... from an email) live on the Vite dev server
      if (config.NODE_ENV === "development" && req.method === "GET" && !req.url.startsWith("/api/")) {
        return reply.redirect(`http://localhost:5173${req.url}`, 302);
      }
      return reply.status(404).send(new ApiError("NOT_FOUND", tx("Tidak ditemukan.", "Not found."), 404).body());
    });
  }

  return app;
}
