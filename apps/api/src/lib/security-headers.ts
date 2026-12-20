import type { FastifyInstance } from "fastify";

/** Strict CSP; Cloudflare Web Analytics (script + beacon) is allowed only when its token is configured. */
export function csp(analytics: boolean): string {
  const script = analytics ? "'self' https://static.cloudflareinsights.com" : "'self'";
  const connect = analytics ? "'self' https://cloudflareinsights.com" : "'self'";
  return (
    `default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src ${script}; ` +
    `connect-src ${connect}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`
  );
}

/** Same headers as the Python version: strict CSP, no sniffing, no framing, no referrer. */
export function securityHeaders(app: FastifyInstance, opts: { analytics?: boolean } = {}): void {
  const policy = csp(!!opts.analytics);
  app.addHook("onSend", async (req, reply) => {
    reply.header("Content-Security-Policy", policy);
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
