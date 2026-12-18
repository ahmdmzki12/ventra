import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";

describe("health", () => {
  it("answers ok and lists missing providers in development", async () => {
    const app = await buildApp({ config: loadConfig({ NODE_ENV: "development" }), webDir: null });
    const r = await app.inject({ method: "GET", url: "/health" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ status: "ok", providers_missing: expect.arrayContaining([expect.stringContaining("llm")]) });
    expect(r.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(r.headers["x-frame-options"]).toBe("DENY");
  });

  it("hides provider details in production", async () => {
    const app = await buildApp({ config: loadConfig({ NODE_ENV: "production" }), webDir: null });
    expect((await app.inject({ method: "GET", url: "/health" })).json().providers_missing).toBeNull();
  });

  it("unknown API paths answer with the standard error object", async () => {
    const app = await buildApp({ config: loadConfig({}), webDir: null });
    const r = await app.inject({ method: "GET", url: "/api/v1/nope" });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ error: { code: "NOT_FOUND", message: "Tidak ditemukan.", details: {} } });
  });
});
