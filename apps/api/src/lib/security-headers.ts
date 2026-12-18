import type { FastifyInstance } from "fastify";

const CSP =
  "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; " +
  "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

/** Same headers as the Python version: strict CSP, no sniffing, no framing, no referrer. */
export function securityHeaders(app: FastifyInstance): void {
  app.addHook("onSend", async (req, reply) => {
    reply.header("Content-Security-Policy", CSP);
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "DENY");
    const url = req.url.split("?")[0] ?? "";
    if (!url.startsWith("/api/") && !reply.hasHeader("cache-control")) {
      // HTML (index.html and every SPA deep link) is always re-checked; Vite's hashed assets never change
      const type = String(reply.getHeader("content-type") ?? "");
      reply.header(
        "Cache-Control",
        type.startsWith("text/html") ? "no-cache" : url.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=3600",
      );
    }
  });
}
