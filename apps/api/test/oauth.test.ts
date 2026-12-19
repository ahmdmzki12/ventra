import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { DevMailer } from "../src/lib/mailer.js";
import { buildServices } from "../src/services.js";
import { Client, H, makeApp, useTestDb } from "./helpers.js";

useTestDb();

const enc = (d: object) => Buffer.from(JSON.stringify(d)).toString("base64url");
const jwt = (claims: object) => `${enc({ alg: "RS256" })}.${enc(claims)}.sig`;

class FakeTokenEndpoint {
  claims: Record<string, unknown> = {};
  calls: [string, Record<string, string>][] = [];
  post = async (url: string, data: Record<string, string>) => {
    this.calls.push([url, data]);
    return { id_token: jwt(this.claims) };
  };
}

const GOOGLE = { GOOGLE_CLIENT_ID: "gid", GOOGLE_CLIENT_SECRET: "gsecret" };
const APPLE = { APPLE_CLIENT_ID: "com.ventra.web", APPLE_CLIENT_SECRET: "apple-jwt" };
const soon = () => Date.now() / 1000 + 300;

async function make(creds: Record<string, string> = {}) {
  const tok = new FakeTokenEndpoint();
  const t = await makeApp({ PUBLIC_BASE_URL: "https://ventra.example", ...creds }, { oauthPost: tok.post });
  return { t, c: t.client, tok };
}

/** Starts a sign-in ("login": existing accounts only) or a sign-up ("register": may create the account). */
async function start(c: Client, provider: string, intent: "login" | "register" = "register") {
  const r = await c.get(`/api/v1/auth/oauth/${provider}/start?intent=${intent}`, { headers: { host: "ventra.example" } });
  expect(r.status).toBe(302);
  return { r, q: Object.fromEntries(new URL(r.location!).searchParams) };
}

describe("Sign in with Google / Apple", () => {
  it("not configured: redirects to the error page", async () => {
    const { c } = await make();
    expect((await c.get("/api/v1/auth/providers")).body).toEqual({ google: false, apple: false, dev: true, mail_dev: true });
    const r = await c.get("/api/v1/auth/oauth/google/start");
    expect(r.status).toBe(303);
    expect(r.location).toBe("/oauth-error/not_configured");
    expect((await c.get("/api/v1/auth/oauth/github/start")).location).toBe("/oauth-error/not_configured");
  });

  it("Google: full flow creates the account and a session; a replayed state fails", async () => {
    const { c, tok } = await make(GOOGLE);
    expect((await c.get("/api/v1/auth/providers")).body.google).toBe(true);
    const { r, q } = await start(c, "google");
    expect(r.location!.startsWith("https://accounts.google.com/")).toBe(true);
    expect(q.redirect_uri).toBe("https://ventra.example/api/v1/auth/oauth/google/callback");
    expect(q.code_challenge_method).toBe("S256");
    tok.claims = { iss: "https://accounts.google.com", aud: "gid", exp: soon(), nonce: q.nonce, email: "Budi@Gmail.com", email_verified: true, name: "Budi  S" };
    const cb = await c.get(`/api/v1/auth/oauth/google/callback?code=abc&state=${q.state}`);
    expect(cb.status).toBe(303);
    expect(cb.location).toBe("/onboarding"); // brand-new account
    expect(tok.calls[0]![1].code_verifier).toBeTruthy();
    expect(tok.calls[0]![1].client_secret).toBe("gsecret");
    const me = (await c.get("/api/v1/auth/me")).body.user;
    expect(me).toMatchObject({ email: "budi@gmail.com", is_guest: false, email_verified: true, name: "Budi S" });
    const again = await c.get(`/api/v1/auth/oauth/google/callback?code=abc&state=${q.state}`);
    expect(again.location).toBe("/oauth-error/state_mismatch");
  });

  it("Google: rejects a bad state, nonce, audience, expiry and an unverified email", async () => {
    const { c, tok } = await make(GOOGLE);
    await start(c, "google");
    expect((await c.get("/api/v1/auth/oauth/google/callback?code=x&state=forged")).location).toBe("/oauth-error/state_mismatch");
    const base = { iss: "accounts.google.com", aud: "gid", exp: soon(), email: "x@gmail.com", email_verified: true };
    const cases: [Record<string, unknown>, string][] = [
      [{ nonce: "wrong" }, "invalid_token"],
      [{ aud: "other" }, "invalid_token"],
      [{ exp: Date.now() / 1000 - 5 }, "invalid_token"],
      [{ email_verified: false }, "email_unverified"],
    ];
    for (const [bad, code] of cases) {
      const { q } = await start(c, "google");
      tok.claims = { ...base, nonce: q.nonce, ...bad };
      const r = await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`);
      expect(r.location, JSON.stringify(bad)).toBe(`/oauth-error/${code}`);
    }
    expect((await c.get("/api/v1/auth/me")).status).toBe(401);
  });

  it("Google: signs into the existing account, verifies it, and skips onboarding", async () => {
    const { t, c, tok } = await make(GOOGLE);
    const uid = (await c.post("/api/v1/auth/register", { email: "sari@gmail.com", password: "supersecret1" })).body.user.id;
    await t.s.repo.markVerified(uid);
    expect((await c.post("/api/v1/account/onboarding", { goal: "both" }, H)).status).toBe(200);
    c.clearCookies();
    const { q } = await start(c, "google");
    tok.claims = { iss: "https://accounts.google.com", aud: "gid", exp: soon(), nonce: q.nonce, email: "sari@gmail.com", email_verified: true };
    const r = await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`);
    expect(r.location).toBe("/dashboard");
    expect((await c.get("/api/v1/auth/me")).body.user.id).toBe(uid);
  });

  it("Google: verifies an unverified password account", async () => {
    const { c, tok } = await make(GOOGLE);
    const uid = (await c.post("/api/v1/auth/register", { email: "budi@gmail.com", password: "supersecret1" })).body.user.id;
    c.clearCookies();
    const { q } = await start(c, "google");
    tok.claims = { iss: "https://accounts.google.com", aud: "gid", exp: soon(), nonce: q.nonce, email: "budi@gmail.com", email_verified: true };
    await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`);
    expect((await c.get("/api/v1/auth/me")).body.user).toMatchObject({ id: uid, email_verified: true });
  });

  it("Apple: form_post callback with a SameSite=None secure state cookie", async () => {
    const { c, tok } = await make(APPLE);
    const { r, q } = await start(c, "apple");
    expect(q.response_mode).toBe("form_post");
    const cookie = String(r.headers["set-cookie"]).toLowerCase();
    expect(cookie).toContain("samesite=none");
    expect(cookie).toContain("secure");
    tok.claims = { iss: "https://appleid.apple.com", aud: "com.ventra.web", exp: soon(), nonce: q.nonce, email: "abc@privaterelay.appleid.com", email_verified: "true" };
    const cb = await c.req("POST", "/api/v1/auth/oauth/apple/callback", {
      body: new URLSearchParams({ code: "c1", state: q.state! }).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
    expect(cb.status).toBe(303);
    expect(cb.location).toBe("/onboarding");
    expect((await c.get("/api/v1/auth/me")).body.user.email).toBe("abc@privaterelay.appleid.com");
  });

  it("signing in with Google never creates an account; signing up does, once", async () => {
    const { t, c, tok } = await make(GOOGLE);
    const claims = (nonce?: string) => ({ iss: "https://accounts.google.com", aud: "gid", exp: soon(), nonce, email: "baru@gmail.com", email_verified: true });
    // "Masuk dengan Google" with an address that has no account: sent to sign-up, nothing created
    let { q } = await start(c, "google", "login");
    tok.claims = claims(q.nonce);
    expect((await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`)).location).toBe("/oauth-error/not_registered");
    expect(await t.s.repo.getUserByEmail("baru@gmail.com")).toBeUndefined();
    expect((await c.get("/api/v1/auth/me")).status).toBe(401);
    // no intent at all is treated as signing in
    const plain = await c.get("/api/v1/auth/oauth/google/start", { headers: { host: "ventra.example" } });
    q = Object.fromEntries(new URL(plain.location!).searchParams);
    tok.claims = claims(q.nonce);
    expect((await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`)).location).toBe("/oauth-error/not_registered");
    // "Daftar dengan Google" creates it
    ({ q } = await start(c, "google", "register"));
    tok.claims = claims(q.nonce);
    expect((await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`)).location).toBe("/onboarding");
    const uid = (await t.s.repo.getUserByEmail("baru@gmail.com"))!.id;
    // now "Masuk dengan Google" works, and signing up again just signs in (no second account)
    c.clearCookies();
    ({ q } = await start(c, "google", "login"));
    tok.claims = claims(q.nonce);
    await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`);
    expect((await c.get("/api/v1/auth/me")).body.user.id).toBe(uid);
    c.clearCookies();
    ({ q } = await start(c, "google", "register"));
    tok.claims = claims(q.nonce);
    await c.get(`/api/v1/auth/oauth/google/callback?code=x&state=${q.state}`);
    expect((await c.get("/api/v1/auth/me")).body.user.id).toBe(uid);
  });

  it("the user cancelling at Google goes to the error page", async () => {
    const { c } = await make(GOOGLE);
    const { q } = await start(c, "google");
    expect((await c.get(`/api/v1/auth/oauth/google/callback?error=access_denied&state=${q.state}`)).location).toBe("/oauth-error/cancelled");
  });

  it("opened on another local alias: moves to the configured address first; never loops behind a proxy", async () => {
    const config = loadConfig({ NODE_ENV: "test", DATABASE_URL: process.env.TEST_DATABASE_URL, PUBLIC_BASE_URL: "http://localhost:8000", ...GOOGLE });
    const s = buildServices({ config, mailer: new DevMailer(false), log: () => {} });
    await s.dbState.start();
    const app = await buildApp({ config, services: s, webDir: null });
    const c = new Client(app);
    const r = await c.get("/api/v1/auth/oauth/google/start", { headers: { host: "127.0.0.1:8000" } });
    expect(r.status).toBe(302);
    expect(r.location).toBe("http://localhost:8000/api/v1/auth/oauth/google/start?intent=login");
    expect(r.headers["set-cookie"]).toBeUndefined();
    const r2 = await c.get("/api/v1/auth/oauth/google/start", { headers: { host: "10.0.0.5:8000" } });
    expect(r2.location!.startsWith("https://accounts.google.com/")).toBe(true);
    await app.close();
    await s.dbState.close();
  });
});
