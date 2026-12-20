import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { makeApp, useTestDb } from "./helpers.js";

describe("health without a database", () => {
  it("still answers, says the database is missing, and lists missing providers in development", async () => {
    const app = await buildApp({ config: loadConfig({ NODE_ENV: "development" }), services: null, webDir: null });
    const r = await app.inject({ method: "GET", url: "/health" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: "degraded", database: "not_configured", providers_missing: expect.arrayContaining([expect.stringContaining("llm")]) });
    expect(r.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(r.headers["x-frame-options"]).toBe("DENY");
  });

  it("hides provider details in production", async () => {
    const app = await buildApp({ config: loadConfig({ NODE_ENV: "production" }), services: null, webDir: null });
    expect((await app.inject({ method: "GET", url: "/health" })).json().providers_missing).toBeNull();
  });

  it("Cloudflare analytics: off by default; the token opens the CSP for its script and beacon and reaches the web app", async () => {
    const off = await buildApp({ config: loadConfig({}), services: null, webDir: null });
    const r0 = await off.inject({ method: "GET", url: "/api/v1/site" });
    expect(r0.statusCode).toBe(200);
    expect(r0.json()).toEqual({ cf_analytics_token: null });
    expect(r0.headers["content-security-policy"]).not.toContain("cloudflareinsights");
    const on = await buildApp({ config: loadConfig({ CF_ANALYTICS_TOKEN: "abc123" }), services: null, webDir: null });
    const r1 = await on.inject({ method: "GET", url: "/api/v1/site" });
    expect(r1.json()).toEqual({ cf_analytics_token: "abc123" });
    expect(r1.headers["content-security-policy"]).toContain("script-src 'self' https://static.cloudflareinsights.com");
    expect(r1.headers["content-security-policy"]).toContain("connect-src 'self' https://cloudflareinsights.com");
  });

  it("API calls explain that the database is not set up", async () => {
    const app = await buildApp({ config: loadConfig({}), services: null, webDir: null });
    const r = await app.inject({ method: "GET", url: "/api/v1/auth/session" });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("DB_UNAVAILABLE");
  });
});

describe("health with the database", () => {
  useTestDb();
  it("is ok, and unknown API paths answer with the standard error object", async () => {
    const t = await makeApp();
    expect((await t.client.get("/health")).body).toMatchObject({ status: "ok", database: "ready", version: expect.stringMatching(/^0\.2\.1/) });
    const r = await t.client.get("/api/v1/nope");
    expect(r.status).toBe(404);
    expect(r.body).toEqual({ error: { code: "NOT_FOUND", message: "Tidak ditemukan.", details: {} } });
  });
});
