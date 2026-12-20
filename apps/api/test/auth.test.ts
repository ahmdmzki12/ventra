import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { users } from "../src/db/schema.js";
import { MailError } from "../src/lib/mailer.js";
import { H, makeApp, register, resetToken, useTestDb, verifyToken } from "./helpers.js";

const tdb = useTestDb();
const setUser = (email: string, values: Partial<typeof users.$inferInsert>) => tdb.db().update(users).set(values).where(eq(users.email, email));

describe("register, cookie session, CSRF", () => {
  it("registers, keeps the token in an HttpOnly cookie, and blocks cookie writes without the CSRF header", async () => {
    const t = await makeApp();
    const c = t.client;
    expect((await c.get("/api/v1/auth/me")).status).toBe(401);
    const r = await c.post("/api/v1/auth/register", { email: "A@Example.com", password: "supersecret1" });
    expect(r.status).toBe(201);
    expect(r.body.user.email).toBe("a@example.com");
    expect(String(r.headers["set-cookie"]).toLowerCase()).toContain("httponly");
    // a browser-session cookie: closing the browser signs the account out
    expect(String(r.headers["set-cookie"]).toLowerCase()).not.toMatch(/max-age|expires/);
    expect((await c.get("/api/v1/auth/me")).status).toBe(200); // cookie works for reads
    // cookie + no custom header = CSRF blocked
    expect((await c.post("/api/v1/account/onboarding", {})).status).toBe(403);
    expect((await c.post("/api/v1/account/onboarding", {}, H)).body.error.code).toBe("EMAIL_UNVERIFIED");
    expect((await c.post("/api/v1/auth/verify", { token: verifyToken(t.mailer, "a@example.com") })).status).toBe(200);
    expect((await c.post("/api/v1/account/onboarding", {}, H)).status).toBe(200);
    expect((await c.post("/api/v1/auth/register", { email: "a@example.com", password: "supersecret1" })).status).toBe(409);
  });

  it("rejects weak passwords and bad emails, with the email error code", async () => {
    const { client: c } = await makeApp();
    expect((await c.post("/api/v1/auth/register", { email: "bad", password: "supersecret1" })).status).toBe(422);
    expect((await c.post("/api/v1/auth/register", { email: "a@b.co", password: "short" })).status).toBe(422);
    const typo = await c.post("/api/v1/auth/register", { email: "ana@gmial.com", password: "supersecret1" });
    expect(typo.status).toBe(422);
    expect(typo.body.error.code).toBe("EMAIL_TYPO");
    expect((await c.post("/api/v1/auth/register", { email: 5 })).status).toBe(422);
  });

  it("limits sign-ups per IP per hour", async () => {
    const { client: c } = await makeApp();
    const codes = [];
    for (let i = 0; i < 10; i++) codes.push((await c.post("/api/v1/auth/register", { email: `u${i}@example.com`, password: "supersecret1" })).status);
    expect(codes.slice(0, 8)).toEqual(Array(8).fill(201));
    expect(codes[8]).toBe(429);
  });

  it("keeps the account but says so when the mail server is down", async () => {
    const down = { dev: false, describe: "", send: async () => Promise.reject(new MailError("connection", "refused")) };
    const t = await makeApp({}, { mailer: down });
    const r = await t.client.post("/api/v1/auth/register", { email: "ana@example.com", password: "supersecret1" });
    expect(r.status).toBe(201);
    expect(r.body.verification_sent).toBe(false);
    const errs = await t.s.repo.listErrors({ limit: 10 });
    expect(errs[0]?.source).toBe("email");
  });

  it("does not keep an account whose mailbox the mail server rejects", async () => {
    const nouser = { dev: false, describe: "", send: async () => Promise.reject(new MailError("recipient", "550")) };
    const t = await makeApp({}, { mailer: nouser });
    const r = await t.client.post("/api/v1/auth/register", { email: "ana@example.com", password: "supersecret1" });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe("EMAIL_UNDELIVERABLE");
    expect(await t.s.repo.getUserByEmail("ana@example.com")).toBeUndefined();
  });

  it("stores passwords in the Python-compatible scrypt format", async () => {
    const t = await makeApp();
    await register(t, "ana@example.com");
    const u = await t.s.repo.getUserByEmail("ana@example.com");
    expect(u?.pwHash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  });
});

describe("login", () => {
  it("rate-limits wrong passwords", async () => {
    const t = await makeApp();
    await register(t);
    for (let i = 0; i < 5; i++) expect((await t.client.post("/api/v1/auth/login", { email: "alice@example.com", password: "nope-nope" })).status).toBe(401);
    expect((await t.client.post("/api/v1/auth/login", { email: "alice@example.com", password: "supersecret1" })).status).toBe(429);
    const acts = (await t.s.repo.listAudit({ limit: 20 })).map((e) => e.action);
    expect(acts).toContain("auth.login_failed");
    expect(acts).toContain("auth.login_blocked");
  });

  it("logs in, logs out and forgets the session", async () => {
    const t = await makeApp();
    await register(t);
    t.client.clearCookies();
    const r = await t.client.post("/api/v1/auth/login", { email: " Alice@Example.com ", password: "supersecret1" });
    expect(r.status).toBe(200);
    expect(r.body.user.email_verified).toBe(true);
    expect((await t.client.post("/api/v1/auth/logout", {}, H)).status).toBe(200);
    expect((await t.client.get("/api/v1/auth/me")).status).toBe(401);
    expect((await t.client.get("/api/v1/auth/me", { headers: { authorization: `Bearer ${r.cookies.ventra_session}` } })).status).toBe(401);
  });

  it("the session endpoint never answers 401", async () => {
    const t = await makeApp();
    const r = await t.client.get("/api/v1/auth/session");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ user: null });
    await register(t, "ana@example.com");
    expect((await t.client.get("/api/v1/auth/session")).body.user.email).toBe("ana@example.com");
  });

  it("refuses an expired session", async () => {
    const t = await makeApp();
    const hdr = await register(t);
    await tdb.db().execute(sql`UPDATE sessions SET expires_at = '2000-01-01 00:00:00'`);
    expect((await t.client.get("/api/v1/auth/me", { headers: hdr, noCookies: true })).status).toBe(401);
  });
});

describe("email verification", () => {
  it("sends a link, blocks until verified, link works without being signed in and only once", async () => {
    const t = await makeApp();
    const c = t.client;
    const r = await c.post("/api/v1/auth/register", { email: "sinta@example.com", password: "supersecret1", name: "  Sinta   Dewi " });
    expect(r.body.user.email_verified).toBe(false);
    expect(r.body.user.name).toBe("Sinta Dewi");
    const msg = t.mailer.outbox.at(-1)!;
    expect(msg.to).toBe("sinta@example.com");
    expect(msg.text).toContain("Halo, Sinta Dewi.");
    expect(msg.text).toContain("http://localhost:3000/verify/"); // browser route, not /#/verify
    expect((await c.get("/api/v1/auth/me")).status).toBe(200);
    expect((await c.get("/api/v1/subscription")).body.error.code).toBe("EMAIL_UNVERIFIED");
    const tok = verifyToken(t.mailer, "sinta@example.com");
    c.clearCookies();
    expect((await c.post("/api/v1/auth/verify", { token: tok })).status).toBe(200);
    expect((await c.post("/api/v1/auth/verify", { token: tok })).body.error.code).toBe("VERIFY_INVALID");
    const login = await c.post("/api/v1/auth/login", { email: "sinta@example.com", password: "supersecret1" });
    expect(login.body.user.email_verified).toBe(true);
    expect((await c.get("/api/v1/subscription")).status).toBe(200);
  });

  it("refuses bad and expired links", async () => {
    const t = await makeApp();
    await t.client.post("/api/v1/auth/register", { email: "sinta@example.com", password: "supersecret1" });
    expect((await t.client.post("/api/v1/auth/verify", { token: "nope" })).status).toBe(400);
    expect((await t.client.post("/api/v1/auth/verify", { token: "   " })).status).toBe(400);
    const tok = verifyToken(t.mailer, "sinta@example.com");
    await setUser("sinta@example.com", { verifyExpires: new Date(Date.now() - 60_000) });
    const r = await t.client.post("/api/v1/auth/verify", { token: tok });
    expect(r.status).toBe(410);
    expect(r.body.error.code).toBe("VERIFY_EXPIRED");
    expect((await t.client.get("/api/v1/auth/me")).body.user.email_verified).toBe(false);
  });

  it("resend has a cooldown and replaces the old link", async () => {
    const t = await makeApp();
    await t.client.post("/api/v1/auth/register", { email: "sinta@example.com", password: "supersecret1" });
    const old = verifyToken(t.mailer, "sinta@example.com");
    const r = await t.client.post("/api/v1/auth/verify/resend", {}, H);
    expect(r.status).toBe(429);
    expect(r.body.error.details.retry_after).toBeGreaterThan(0);
    expect(r.body.error.details.retry_after).toBeLessThanOrEqual(60);
    await setUser("sinta@example.com", { verifySentAt: new Date(Date.now() - 61_000) });
    expect((await t.client.post("/api/v1/auth/verify/resend", {}, H)).status).toBe(200);
    const fresh = verifyToken(t.mailer, "sinta@example.com");
    expect(fresh).not.toBe(old);
    expect(t.mailer.outbox).toHaveLength(2);
    expect((await t.client.post("/api/v1/auth/verify", { token: old })).status).toBe(400);
    expect((await t.client.post("/api/v1/auth/verify", { token: fresh })).status).toBe(200);
    expect((await t.client.post("/api/v1/auth/verify/resend", {}, H)).body.already_verified).toBe(true);
  });

  it("resend needs a session and the CSRF header; tokens are stored only as hashes", async () => {
    const t = await makeApp();
    await t.client.post("/api/v1/auth/register", { email: "sinta@example.com", password: "supersecret1" });
    expect((await t.client.post("/api/v1/auth/verify/resend", {})).status).toBe(403);
    const tok = verifyToken(t.mailer, "sinta@example.com");
    const row = await t.s.repo.getUserByEmail("sinta@example.com");
    expect(JSON.stringify(row)).not.toContain(tok);
    expect(row?.verifyHash).toHaveLength(64);
    t.client.clearCookies();
    expect((await t.client.post("/api/v1/auth/verify/resend", {}, H)).status).toBe(401);
  });
});

describe("forgot / reset password", () => {
  it("same answer for known and unknown addresses; single-use, hashed token", async () => {
    const t = await makeApp();
    const c = t.client;
    await register(t, "ana@example.com");
    c.clearCookies();
    const a = await c.post("/api/v1/auth/forgot", { email: "ana@example.com" });
    const b = await c.post("/api/v1/auth/forgot", { email: "nobody@example.com" });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body).toEqual(b.body);
    const tok = resetToken(t.mailer, "ana@example.com");
    const row = await t.s.repo.getUserByEmail("ana@example.com");
    expect(row?.resetHash).toBeTruthy();
    expect(row?.resetHash).not.toContain(tok);
    const chk = await c.get(`/api/v1/auth/reset/${tok}`);
    expect(chk.status).toBe(200);
    expect(chk.body.email).toBe("a•••a@example.com");
    expect((await c.post("/api/v1/auth/reset", { token: tok, password: "short" })).status).toBe(422);
    expect((await c.post("/api/v1/auth/reset", { token: tok, password: "brandnewpass9" })).status).toBe(200);
    expect((await c.post("/api/v1/auth/reset", { token: tok, password: "another1pass" })).status).toBe(400);
    expect((await c.get(`/api/v1/auth/reset/${tok}`)).status).toBe(400);
    expect((await c.post("/api/v1/auth/login", { email: "ana@example.com", password: "supersecret1" })).status).toBe(401);
    expect((await c.post("/api/v1/auth/login", { email: "ana@example.com", password: "brandnewpass9" })).status).toBe(200);
  });

  it("expired links fail; a new link signs out old sessions", async () => {
    const t = await makeApp();
    const hdr = await register(t, "ana@example.com");
    t.client.clearCookies();
    await t.client.post("/api/v1/auth/forgot", { email: "ana@example.com" });
    const tok = resetToken(t.mailer, "ana@example.com");
    await setUser("ana@example.com", { resetExpires: new Date("2000-01-01T00:00:00Z") });
    expect((await t.client.get(`/api/v1/auth/reset/${tok}`)).status).toBe(410);
    expect((await t.client.post("/api/v1/auth/reset", { token: tok, password: "brandnewpass9" })).status).toBe(410);
    await setUser("ana@example.com", { resetSentAt: null });
    await t.client.post("/api/v1/auth/forgot", { email: "ana@example.com" });
    const tok2 = resetToken(t.mailer, "ana@example.com");
    expect(tok2).not.toBe(tok);
    expect((await t.client.post("/api/v1/auth/reset", { token: tok2, password: "brandnewpass9" })).status).toBe(200);
    expect((await t.client.get("/api/v1/auth/me", { headers: hdr, noCookies: true })).status).toBe(401);
  });

  it("has a cooldown per account and ignores a foreign Host header in links", async () => {
    const t = await makeApp();
    await register(t, "ana@example.com");
    await t.client.req("POST", "/api/v1/auth/forgot", { json: { email: "ana@example.com" }, headers: { host: "evil.example.net" } });
    await t.client.post("/api/v1/auth/forgot", { email: "ana@example.com" });
    const resets = t.mailer.outbox.filter((m) => m.text.includes("/reset/"));
    expect(resets).toHaveLength(1);
    expect(resets[0]!.text).not.toContain("evil.example.net");
    expect(resets[0]!.text).toContain("http://localhost:3000/reset/");
  });
});

describe("guests and IP blocks", () => {
  it("guest session has no email and counts as verified", async () => {
    const t = await makeApp();
    const r = await t.client.post("/api/v1/auth/guest");
    expect(r.status).toBe(201);
    expect(r.body.user.is_guest).toBe(true);
    expect(r.body.user.email).toBeNull();
    expect(r.body.user.email_verified).toBe(true);
    const sub = await t.client.get("/api/v1/subscription");
    expect(sub.body).toMatchObject({ plan: "tamu", limit: 1, used: 0, remaining: 1, guest: true });
  });

  it("one guest account per IP", async () => {
    const t = await makeApp({ GUEST_PER_IP_DAYS: "30" });
    const r = await t.client.post("/api/v1/auth/guest");
    expect(r.status).toBe(201);
    t.client.clearCookies();
    const r2 = await t.client.post("/api/v1/auth/guest");
    expect(r2.status).toBe(429);
    expect(r2.body.error.code).toBe("GUEST_LIMIT");
    expect((await t.s.repo.getUser(r.body.user.id))?.createdIp).toBe("127.0.0.1");
  });

  it("a blocked IP cannot sign in or start a guest session", async () => {
    const t = await makeApp();
    await register(t, "user@example.com");
    t.client.clearCookies();
    await t.s.repo.addIpBlock("127.0.0.1", "t", "x");
    const r = await t.client.post("/api/v1/auth/guest");
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("IP_BLOCKED");
    expect((await t.client.post("/api/v1/auth/login", { email: "user@example.com", password: "supersecret1" })).status).toBe(403);
    await t.s.repo.removeIpBlock("127.0.0.1");
    expect((await t.client.post("/api/v1/auth/login", { email: "user@example.com", password: "supersecret1" })).status).toBe(200);
  });

  it("uses only the address added by the trusted proxy, not one the client wrote", async () => {
    const t = await makeApp({ GUEST_PER_IP_DAYS: "30" });
    // Hostinger's proxy appends the real client address; a client-written value before it must be ignored
    const r = await t.client.req("POST", "/api/v1/auth/guest", { headers: { "x-forwarded-for": "6.6.6.6, 203.0.113.7" } });
    expect((await t.s.repo.getUser(r.body.user.id))?.createdIp).toBe("203.0.113.7");
  });
});

describe("onboarding and account self-service", () => {
  it("new users onboard after verifying; returning users are already onboarded", async () => {
    const t = await makeApp();
    const c = t.client;
    const r = await c.post("/api/v1/auth/register", { email: "baru@example.com", password: "supersecret1" });
    expect(r.body.user.onboarded).toBe(false);
    expect((await c.post("/api/v1/account/onboarding", { goal: "smart" }, H)).status).toBe(403);
    await c.post("/api/v1/auth/verify", { token: verifyToken(t.mailer, "baru@example.com") });
    expect((await c.post("/api/v1/account/onboarding", { goal: "nope" }, H)).status).toBe(422);
    const ok = await c.post("/api/v1/account/onboarding", { goal: "smart" }, H);
    expect(ok.status).toBe(200);
    expect(ok.body.user).toMatchObject({ onboarded: true, goal: "smart" });
    await c.post("/api/v1/auth/logout", {}, H);
    expect((await c.post("/api/v1/auth/login", { email: "baru@example.com", password: "supersecret1" })).body.user.onboarded).toBe(true);
  });

  it("onboarding needs a session and the CSRF header", async () => {
    const t = await makeApp();
    expect((await t.client.post("/api/v1/account/onboarding", {})).status).toBe(401);
    await t.client.post("/api/v1/auth/guest");
    expect((await t.client.post("/api/v1/account/onboarding", {})).status).toBe(403);
    expect((await t.client.post("/api/v1/account/onboarding", {}, H)).body.user.onboarded).toBe(true);
  });

  it("changes name and password (other devices signed out), deletes the account", async () => {
    const t = await makeApp();
    const hdr = await register(t, "ana@example.com");
    const c = t.client;
    expect((await c.req("PATCH", "/api/v1/account/profile", { json: { name: "<b>" }, headers: H })).status).toBe(422);
    const named = await c.req("PATCH", "/api/v1/account/profile", { json: { name: "  Ana   Putri " }, headers: H });
    expect(named.status).toBe(200);
    expect(named.body.user.name).toBe("Ana Putri");
    expect((await c.req("POST", "/api/v1/account/password", { json: { current: "salah123", new: "barubaru1" }, headers: hdr, noCookies: true })).status).toBe(403);
    const r = await c.req("POST", "/api/v1/account/password", { json: { current: "supersecret1", new: "barubaru1" }, headers: hdr, noCookies: true });
    expect(r.status).toBe(200);
    expect((await c.get("/api/v1/auth/me", { headers: hdr, noCookies: true })).status).toBe(401); // old session signed out
    const fresh = { authorization: `Bearer ${r.cookies.ventra_session}` };
    expect((await c.get("/api/v1/auth/me", { headers: fresh, noCookies: true })).status).toBe(200); // this device stays in
    expect((await c.req("DELETE", "/api/v1/account", { json: { confirm: "x@y.z" }, headers: fresh, noCookies: true })).status).toBe(422);
    expect((await c.req("DELETE", "/api/v1/account", { json: { confirm: "ANA@example.com" }, headers: fresh, noCookies: true })).status).toBe(200);
    expect(await t.s.repo.getUserByEmail("ana@example.com")).toBeUndefined();
  });

  it("an admin account cannot delete itself", async () => {
    const t = await makeApp({ ADMIN_EMAILS: "boss@example.com" });
    const hdr = await register(t, "boss@example.com");
    expect((await t.client.get("/api/v1/auth/me", { headers: hdr, noCookies: true })).body.user.is_admin).toBe(true);
    const r = await t.client.req("DELETE", "/api/v1/account", { json: { confirm: "boss@example.com" }, headers: hdr, noCookies: true });
    expect(r.status).toBe(403);
  });

  it("ADMIN_EMAILS upgrades a session that was already open (no new login)", async () => {
    const t = await makeApp({ ADMIN_EMAILS: "Boss@Example.com" });
    const hdr = await register(t, "boss@example.com");
    await t.s.repo.setRole("boss@example.com", "user"); // as if the address was listed after this login
    expect((await t.client.get("/api/v1/auth/me", { headers: hdr, noCookies: true })).body.user.is_admin).toBe(true);
    expect((await t.client.get("/api/v1/admin/stats", { headers: hdr, noCookies: true })).status).toBe(200);
    expect((await t.s.repo.getUserByEmail("boss@example.com"))!.role).toBe("admin");
  });

  it("subscription shows the monthly plan quota", async () => {
    const t = await makeApp();
    const hdr = await register(t);
    const r = await t.client.get("/api/v1/subscription", { headers: hdr, noCookies: true });
    expect(r.body).toMatchObject({ plan: "free", limit: 5, used: 0, remaining: 5, plans: { free: 5, pro: 50, team: 200 } });
  });
});

describe("database availability", () => {
  it("API calls answer 503 with the reason while the database is not ready", async () => {
    const t = await makeApp();
    t.s.dbState.status = "error";
    const r = await t.client.get("/api/v1/auth/session");
    expect(r.status).toBe(503);
    expect(r.body.error).toMatchObject({ code: "DB_UNAVAILABLE", details: { database: "error" } });
    expect((await t.client.get("/health")).body).toMatchObject({ status: "degraded", database: "error" });
    t.s.dbState.status = "ready";
    expect((await t.client.get("/health")).body).toMatchObject({ status: "ok", database: "ready" });
  });
});
