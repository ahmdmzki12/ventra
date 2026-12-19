import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

// A tiny stand-in for apps/web/dist
const webDir = mkdtempSync(join(tmpdir(), "ventra-web-"));
mkdirSync(join(webDir, "assets"));
writeFileSync(join(webDir, "index.html"), "<!doctype html><div id=app></div>");
writeFileSync(join(webDir, "assets", "index-abc123.js"), "console.log(1)");
writeFileSync(join(webDir, "favicon.svg"), "<svg/>");
afterAll(() => rmSync(webDir, { recursive: true, force: true }));

const app = await buildApp({ config: loadConfig({ NODE_ENV: "production" }), services: null, webDir });

describe("serving the React build", () => {
  it("serves index.html at / and never lets it be cached stale", async () => {
    const r = await app.inject({ method: "GET", url: "/" });
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain('<div id=app>');
    expect(r.headers["cache-control"]).toBe("no-cache");
  });

  it("answers React Router deep links with index.html", async () => {
    const r = await app.inject({ method: "GET", url: "/riwayat/123" });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("text/html");
    expect(r.headers["cache-control"]).toBe("no-cache");
  });

  it("caches hashed Vite assets for a year", async () => {
    const r = await app.inject({ method: "GET", url: "/assets/index-abc123.js" });
    expect(r.statusCode).toBe(200);
    expect(r.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  it("caches other public files for an hour", async () => {
    const r = await app.inject({ method: "GET", url: "/favicon.svg" });
    expect(r.headers["cache-control"]).toBe("public, max-age=3600");
  });

  it("never answers API paths with the SPA page", async () => {
    const r = await app.inject({ method: "GET", url: "/api/v1/nope" });
    expect(r.headers["content-type"]).toContain("application/json");
    expect(r.json().error.code).toBe("DB_UNAVAILABLE"); // no database in this test app
  });
});
