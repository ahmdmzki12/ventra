// Port of legacy/backend/tests/test_admin.py: access control, user management, missions, audit + error logs, CSV, IP blocks.
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ProviderError } from "../src/pipeline/errors.js";
import { FakeLLM, FakeSearch, fakeProviders } from "./fakes.js";
import { makeApp, register, useTestDb, type TestApp } from "./helpers.js";

useTestDb();

type Hdr = Record<string, string>;

async function setup(llm = new FakeLLM()) {
  const t = await makeApp({}, { providers: fakeProviders({ llm, search: new FakeSearch() }) });
  const user = await register(t, "user@example.com");
  const admin = await register(t, "boss@example.com");
  await t.s.repo.setRole("boss@example.com", "admin");
  t.client.clearCookies();
  return { t, user, admin };
}

/** Bearer-only request (no cookies), like the Python tests. */
const call = (t: TestApp, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, h?: Hdr, json?: unknown) =>
  t.client.req(method, url, { headers: h, json, noCookies: true });

const uidOf = async (t: TestApp, email: string) => (await t.s.repo.getUserByEmail(email))!.id;

describe("admin API", () => {
  it("only verified admins get in", async () => {
    const { t, user, admin } = await setup();
    for (const p of ["stats", "users", "missions", "audit", "errors", "system", "ip-blocks"]) {
      const path = `/api/v1/admin/${p}`;
      expect((await call(t, "GET", path)).status, path).toBe(401);
      expect((await call(t, "GET", path, user)).status, path).toBe(403);
      expect((await call(t, "GET", path, admin)).status, path).toBe(200);
    }
    expect((await call(t, "GET", "/api/v1/auth/me", admin)).body.user.is_admin).toBe(true);
    expect((await call(t, "GET", "/api/v1/auth/me", user)).body.user.is_admin).toBe(false);
    // an unverified admin is still blocked (verification comes first)
    await t.s.repo.db.execute(sql.raw("update users set email_verified = 0 where email = 'boss@example.com'"));
    expect((await call(t, "GET", "/api/v1/admin/stats", admin)).status).toBe(403);
  });

  it("user list never exposes secrets and search works", async () => {
    const { t, admin } = await setup();
    const r = (await call(t, "GET", "/api/v1/admin/users?q=user%40", admin)).body;
    expect(r.total).toBe(1);
    expect(r.users[0].email).toBe("user@example.com");
    const text = (await call(t, "GET", "/api/v1/admin/users", admin)).text;
    for (const secret of ["pw_hash", "pwHash", "verify_hash", "verifyHash", "scrypt", "token"]) expect(text).not.toContain(secret);
    // % and _ are taken literally
    expect((await call(t, "GET", "/api/v1/admin/users?q=%25", admin)).body.total).toBe(0);
    const d = (await call(t, "GET", `/api/v1/admin/users/${await uidOf(t, "user@example.com")}`, admin)).body;
    expect(d.user.email_verified).toBe(true);
    expect(d.usage.limit).toBe(5);
    expect(d.activity.some((a: { action: string }) => a.action === "auth.register")).toBe(true);
    expect((await call(t, "GET", "/api/v1/admin/users?kind=admin", admin)).body.total).toBe(1);
  });

  it("deleting a user requires the typed email and removes everything", async () => {
    const { t, user, admin } = await setup();
    const uid = await uidOf(t, "user@example.com");
    const mid = (await call(t, "POST", "/api/v1/missions", user, { type: "smart_purchase", input: { url: "https://example.com/x" } })).body.id;
    expect((await call(t, "DELETE", `/api/v1/admin/users/${uid}`, admin, { confirm_email: "salah@example.com" })).status).toBe(422);
    expect((await call(t, "DELETE", `/api/v1/admin/users/${uid}`, admin, { confirm_email: " USER@example.com " })).status).toBe(200);
    expect(await t.s.repo.getUser(uid)).toBeUndefined();
    expect(await t.s.repo.getMissionAny(mid)).toBeUndefined();
    expect((await call(t, "GET", "/api/v1/auth/me", user)).status).toBe(401); // their sessions are gone too
    const log = (await call(t, "GET", "/api/v1/admin/audit?action=admin.", admin)).body.entries;
    expect(log[0].action).toBe("admin.user_deleted");
    expect(log[0].target_email).toBe("user@example.com");
    expect(log[0].actor_email).toBe("boss@example.com");
    expect(log[0].detail.missions_deleted).toBe(1);
  });

  it("an admin cannot delete themself or other admins", async () => {
    const { t, admin } = await setup();
    const me = await uidOf(t, "boss@example.com");
    expect((await call(t, "DELETE", `/api/v1/admin/users/${me}`, admin, { confirm_email: "boss@example.com" })).status).toBe(403);
    await t.s.repo.setRole("user@example.com", "admin");
    const other = await uidOf(t, "user@example.com");
    expect((await call(t, "DELETE", `/api/v1/admin/users/${other}`, admin, { confirm_email: "user@example.com" })).status).toBe(403);
    expect((await call(t, "POST", `/api/v1/admin/users/${me}/revoke`, admin)).status).toBe(403);
  });

  it("plan, verify, resend, revoke, reset link", async () => {
    const { t, user, admin } = await setup();
    const uid = await uidOf(t, "user@example.com");
    expect((await call(t, "POST", `/api/v1/admin/users/${uid}/plan`, admin, { plan: "gold" })).status).toBe(422);
    expect((await call(t, "POST", `/api/v1/admin/users/${uid}/plan`, admin, { plan: "pro" })).body.user.plan).toBe("pro");
    await t.client.post("/api/v1/auth/register", { email: "baru@example.com", password: "supersecret1" });
    t.client.clearCookies();
    const nid = await uidOf(t, "baru@example.com");
    const n0 = t.mailer.outbox.length;
    expect((await call(t, "POST", `/api/v1/admin/users/${nid}/resend`, admin)).status).toBe(200);
    expect(t.mailer.outbox).toHaveLength(n0 + 1);
    expect((await call(t, "POST", `/api/v1/admin/users/${nid}/verify`, admin)).body.user.email_verified).toBe(true);
    expect((await call(t, "POST", `/api/v1/admin/users/${nid}/resend`, admin)).status).toBe(409);
    expect((await call(t, "POST", `/api/v1/admin/users/${nid}/reset-link`, admin)).status).toBe(200);
    expect(t.mailer.outbox.at(-1)!.text).toContain("/reset/");
    expect((await call(t, "POST", `/api/v1/admin/users/${uid}/revoke`, admin)).body.sessions).toBeGreaterThanOrEqual(1);
    expect((await call(t, "GET", "/api/v1/auth/me", user)).status).toBe(401);
    const actions = (await call(t, "GET", "/api/v1/admin/audit", admin)).body.entries.map((e: { action: string }) => e.action);
    for (const a of ["admin.plan_changed", "admin.verify_resent", "admin.user_verified", "admin.sessions_revoked", "admin.reset_sent"]) {
      expect(actions).toContain(a);
    }
  });

  it("login events are logged without passwords", async () => {
    const { t, admin } = await setup();
    await t.client.post("/api/v1/auth/login", { email: "user@example.com", password: "wrong-password-xyz" });
    await t.client.post("/api/v1/auth/login", { email: "nobody@example.com", password: "secret-guess-123" });
    await t.client.post("/api/v1/auth/login", { email: "user@example.com", password: "supersecret1" });
    t.client.clearCookies();
    const r = await call(t, "GET", "/api/v1/admin/audit?action=auth.login", admin);
    const entries = r.body.entries;
    expect(entries.slice(0, 3).map((e: { action: string }) => e.action)).toEqual(["auth.login", "auth.login_failed", "auth.login_failed"]);
    expect(entries[1].detail.reason).toBe("unknown_email");
    expect(entries[2].detail.reason).toBe("wrong_password");
    for (const pw of ["wrong-password-xyz", "secret-guess-123", "supersecret1"]) expect(r.text).not.toContain(pw);
    expect((await call(t, "GET", "/api/v1/admin/audit?q=nobody%40", admin)).body.entries[0].actor_email).toBe("nobody@example.com");
    expect((await call(t, "GET", "/api/v1/admin/stats", admin)).body.failed_logins_today).toBe(2);
  });

  it("audit pagination", async () => {
    const { t, admin } = await setup();
    for (let i = 0; i < 60; i++) await t.s.repo.audit("test.event", { email: `x${i}@example.com` }, null, null, null);
    const first = (await call(t, "GET", "/api/v1/admin/audit?action=test.", admin)).body.entries;
    const second = (await call(t, "GET", `/api/v1/admin/audit?action=test.&before=${first.at(-1).id}`, admin)).body.entries;
    expect(first).toHaveLength(50);
    expect(second).toHaveLength(10);
    expect(first.at(-1).id).toBeGreaterThan(second[0].id);
  });

  it("a failed mission shows in the error log; admin can view, retry and cancel", async () => {
    const llm = new FakeLLM({
      bs_plan: () => {
        throw new ProviderError("LLM provider returned HTTP 503");
      },
    });
    const { t, user, admin } = await setup(llm);
    const mid = (
      await call(t, "POST", "/api/v1/missions", user, { type: "business_starter", input: { description: "Saya ingin jualan kopi", capital: 1000000 } })
    ).body.id;
    expect((await call(t, "POST", `/api/v1/missions/${mid}/run`, user)).status).toBe(202);
    await t.s.queue.idle();
    const errs = (await call(t, "GET", "/api/v1/admin/errors", admin)).body.errors;
    expect(errs[0].mission_id).toBe(mid);
    expect(errs[0].message).toContain("503");
    expect(errs[0].user_email).toBe("user@example.com");
    const lst = (await call(t, "GET", "/api/v1/admin/missions?status=failed", admin)).body;
    expect(lst.total).toBe(1);
    expect(lst.missions[0].owner_email).toBe("user@example.com");
    const d = (await call(t, "GET", `/api/v1/admin/missions/${mid}`, admin)).body;
    expect(d.mission.status).toBe("failed");
    expect(d.events.length).toBeGreaterThan(0);
    const mid2 = (await call(t, "POST", "/api/v1/missions", user, { type: "smart_purchase", input: { url: "https://example.com/y" } })).body.id;
    expect((await call(t, "POST", `/api/v1/admin/missions/${mid2}/cancel`, admin)).status).toBe(200);
    expect((await call(t, "GET", `/api/v1/missions/${mid2}`, user)).body.status).toBe("cancelled");
    expect((await call(t, "POST", `/api/v1/admin/missions/${mid}/cancel`, admin)).status).toBe(409); // failed cannot be cancelled
    expect((await call(t, "POST", `/api/v1/admin/missions/${mid2}/retry`, admin)).status).toBe(409); // only failed ones
    expect((await call(t, "POST", `/api/v1/admin/missions/${mid}/retry`, admin)).status).toBe(202);
    await t.s.queue.idle();
    const acts = (await call(t, "GET", "/api/v1/admin/audit?action=admin.mission", admin)).body.entries.map((e: { action: string }) => e.action);
    expect(acts).toEqual(["admin.mission_retried", "admin.mission_cancelled"]);
  });

  it("IP blocks, guest list and cleanup", async () => {
    const { t, admin } = await setup();
    expect((await call(t, "POST", "/api/v1/admin/ip-blocks", admin, { ip: "bukan-ip" })).status).toBe(422);
    const mine = (await call(t, "GET", "/api/v1/admin/ip-blocks", admin)).body.your_ip;
    expect((await call(t, "POST", "/api/v1/admin/ip-blocks", admin, { ip: mine })).status).toBe(403); // would lock the admin out
    expect((await call(t, "POST", "/api/v1/admin/ip-blocks", admin, { ip: "203.0.113.7", reason: "spam" })).status).toBe(200);
    const b = (await call(t, "GET", "/api/v1/admin/ip-blocks", admin)).body;
    expect(b.blocks[0]).toMatchObject({ ip: "203.0.113.7", reason: "spam", created_by: "boss@example.com" });
    expect((await call(t, "DELETE", "/api/v1/admin/ip-blocks/203.0.113.7", admin)).status).toBe(200);
    expect((await call(t, "DELETE", "/api/v1/admin/ip-blocks/203.0.113.7", admin)).status).toBe(404);

    await t.client.post("/api/v1/auth/guest", {});
    t.client.clearCookies();
    const g = (await call(t, "GET", "/api/v1/admin/ip-blocks", admin)).body.guest_ips;
    expect(g[0]).toMatchObject({ guests: 1, missions: 0, blocked: false });
    const stats = (await call(t, "GET", "/api/v1/admin/stats", admin)).body;
    expect(stats.guests).toBe(1);
    expect(stats.users).toBe(2);
    expect((await call(t, "POST", "/api/v1/admin/guests/cleanup", admin, { older_days: 1 })).body.deleted).toBe(0);
    expect((await call(t, "POST", "/api/v1/admin/guests/cleanup", admin, { without_missions: true })).body.deleted).toBe(1);
    expect((await call(t, "GET", "/api/v1/admin/stats", admin)).body.guests).toBe(0);
  });

  it("system status hides secret values; test email; CSV exports are formula-safe", async () => {
    const { t, admin } = await setup();
    const sys = await call(t, "GET", "/api/v1/admin/system", admin);
    expect(sys.body.email.mode).toBe("dev");
    expect(sys.text).not.toMatch(/password"\s*:\s*"/);
    expect((await call(t, "POST", "/api/v1/admin/test-email", admin, { to: "bukan email" })).status).toBe(422);
    const te = await call(t, "POST", "/api/v1/admin/test-email", admin, {});
    expect(te.body).toMatchObject({ ok: true, to: "boss@example.com", dev: true });
    expect(t.mailer.outbox.at(-1)!.subject).toBe("Email uji coba - Ventra");

    await t.s.repo.setName(await uidOf(t, "user@example.com"), "=HYPERLINK(\"x\")");
    const u = await call(t, "GET", "/api/v1/admin/export/users.csv", admin);
    expect(u.status).toBe(200);
    expect(u.headers["content-type"]).toContain("text/csv");
    expect(u.headers["content-disposition"]).toContain("ventra-users.csv");
    expect(u.text.startsWith("\ufeffid,email,nama")).toBe(true);
    expect(u.text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(u.text).not.toContain("scrypt");
    const a = await call(t, "GET", "/api/v1/admin/export/audit.csv?action=auth.", admin);
    expect(a.text).toContain("auth.register");
    expect((await call(t, "GET", "/api/v1/admin/export/users.csv")).status).toBe(401);
  });
});
