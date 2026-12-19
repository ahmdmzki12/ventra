// The old Python app's SQLite data moves into MySQL and keeps working (sign-in with the old password, missions, logs).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { convertSqlite, insertStatements, toDate, toSqlFile } from "../src/db/import-sqlite.js";
import { hashPassword } from "../src/lib/crypto.js";
import { makeApp, useTestDb } from "./helpers.js";

const db = useTestDb();

// Schema exactly as the Python app created it (backend/data/ventra.db)
const LEGACY_SCHEMA = `
CREATE TABLE users(id text primary key, email text unique not null, pw_hash text, plan text not null default 'free',
  is_guest int not null default 0, created_at text not null, onboarded_at text, goal text, name text, email_verified int not null default 1, role text not null default 'user', last_login_at text, verify_hash text, verify_expires text, verify_sent_at text, created_ip text, last_ip text, reset_hash text, reset_expires text, reset_sent_at text);
CREATE TABLE sessions(token_hash text primary key, user_id text not null, expires_at text not null);
CREATE TABLE missions(id text primary key, owner text not null, type text not null, status text not null,
  input text not null, failure_reason text, question text, created_at text not null, updated_at text not null, started_at text);
CREATE TABLE events(id integer primary key autoincrement, mission_id text not null, type text not null, at text not null, payload text not null);
CREATE TABLE evidence(mission_id text not null, id text not null, data text not null, primary key(mission_id,id));
CREATE TABLE reports(mission_id text primary key, content text not null, validation text not null, created_at text not null);
CREATE TABLE uploads(id text primary key, owner text not null, path text not null, mime text not null, bytes int not null,
  sha256 text not null, created_at text not null, expires_at text not null);
CREATE TABLE audit_log(id integer primary key autoincrement, at text not null, actor_id text, actor_email text,
  action text not null, target_id text, target_email text, detail text, ip text);
CREATE TABLE error_log(id integer primary key autoincrement, at text not null, source text not null, mission_id text,
  user_id text, message text not null);
CREATE TABLE ip_blocks(ip text primary key, reason text, created_at text not null, created_by text);
`;

async function legacyDb(): Promise<string> {
  const file = join(mkdtempSync(join(tmpdir(), "ventra-sqlite-")), "ventra.db");
  const d = new DatabaseSync(file);
  d.exec(LEGACY_SCHEMA);
  const pw = await hashPassword("sandi-lama-123");
  const t = "2026-12-17T02:09:17.721021+00:00";
  d.prepare("INSERT INTO users(id,email,pw_hash,plan,created_at,onboarded_at,name,email_verified,role,created_ip) VALUES (?,?,?,?,?,?,?,?,?,?)").run(
    "usr_aaaaaaaaaaaa", "Lama@Example.com", pw, "pro", t, t, "Pengguna Lama", 1, "user", "198.51.100.4",
  );
  d.prepare("INSERT INTO users(id,email,pw_hash,is_guest,created_at,email_verified) VALUES (?,?,?,?,?,?)").run(
    "usr_bbbbbbbbbbbb", "guest_x@guest.ventra.local", null, 1, "2026-12-16T10:00:00+00:00", 1,
  );
  const ins = d.prepare("INSERT INTO missions VALUES (?,?,?,?,?,?,?,?,?,?)");
  ins.run("mis_done00000001", "usr_aaaaaaaaaaaa", "smart_purchase", "completed", '{"url":"https://shop.example.com/x"}', null, null, t, t, t);
  ins.run("mis_run000000001", "usr_aaaaaaaaaaaa", "business_starter", "running", '{"description":"Kopi"}', null, null, t, t, t);
  ins.run("mis_orphan000001", "usr_gone00000000", "business_starter", "draft", "{}", null, null, t, t, null); // owner no longer exists
  d.prepare("INSERT INTO events(mission_id,type,at,payload) VALUES (?,?,?,?)").run("mis_done00000001", "status_completed", t, '{"reason":null}');
  d.prepare("INSERT INTO evidence VALUES (?,?,?)").run("mis_done00000001", "ev_1", '{"url":"https://a.example.com","title":"A"}');
  d.prepare("INSERT INTO reports VALUES (?,?,?,?)").run("mis_done00000001", '{"type":"smart_purchase","sections":[]}', '{"ok":true}', t);
  d.prepare("INSERT INTO sessions VALUES (?,?,?)").run("h".repeat(64), "usr_aaaaaaaaaaaa", t);
  d.prepare("INSERT INTO uploads VALUES (?,?,?,?,?,?,?,?)").run(
    "upl_1", "usr_aaaaaaaaaaaa", "data/uploads/usr_aaaaaaaaaaaa/abc.png", "image/png", 10, "0".repeat(64), t, t,
  );
  d.prepare("INSERT INTO audit_log(at,actor_id,actor_email,action,detail,ip) VALUES (?,?,?,?,?,?)").run(
    t, "usr_aaaaaaaaaaaa", "lama@example.com", "auth.login", '{"method":"email"}', "198.51.100.4",
  );
  d.prepare("INSERT INTO error_log(at,source,mission_id,user_id,message) VALUES (?,?,?,?,?)").run(t, "provider", "mis_done00000001", "usr_aaaaaaaaaaaa", "HTTP 503");
  d.prepare("INSERT INTO ip_blocks VALUES (?,?,?,?)").run("203.0.113.9", "spam", t, "boss@example.com");
  d.close();
  return file;
}

describe("import from the old SQLite database", () => {
  it("reads old timestamps as UTC", () => {
    expect(toDate("2026-12-17T02:09:17.721021+00:00")!.toISOString()).toBe("2026-12-17T02:09:17.721Z");
    expect(toDate("2026-12-17T09:09:17+07:00")!.toISOString()).toBe("2026-12-17T02:09:17.000Z");
    expect(toDate("2026-12-17 02:09:17")!.toISOString()).toBe("2026-12-17T02:09:17.000Z");
    expect(toDate(null)).toBeNull();
  });

  it("moves users, missions, reports and logs; old passwords keep working", async () => {
    const file = await legacyDb();
    const c = convertSqlite(file, { uploadDir: "/home/u/ventra-data/uploads" });
    const n = Object.fromEntries(c.tables.map((t) => [t.name, t.rows.length]));
    expect(n).toMatchObject({ users: 2, missions: 2, events: 1, evidence: 1, reports: 1, uploads: 1, audit_log: 1, error_log: 1, ip_blocks: 1 });
    expect(c.files).toEqual([["data/uploads/usr_aaaaaaaaaaaa/abc.png", "/home/u/ventra-data/uploads/usr_aaaaaaaaaaaa/abc.png"]]);
    expect(c.notes.join(" ")).toContain("1 misi");
    expect(toSqlFile(c)).toContain("INSERT INTO users");

    const pool = db.pool();
    const t = await makeApp({}); // migrates the schema
    await pool.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const tb of c.tables) for (const stmt of insertStatements(tb)) await pool.query(stmt);
    await pool.query("SET FOREIGN_KEY_CHECKS = 1");

    const u = await t.s.repo.getUserByEmail("lama@example.com");
    expect(u).toMatchObject({ plan: "pro", name: "Pengguna Lama", emailVerified: true, createdIp: "198.51.100.4" });
    expect(u!.createdAt.toISOString()).toBe("2026-12-17T02:09:17.721Z");
    const login = await t.client.post("/api/v1/auth/login", { email: "lama@example.com", password: "sandi-lama-123" });
    expect(login.status).toBe(200);
    const h = { authorization: `Bearer ${login.cookies.ventra_session}` };
    const list = (await t.client.get("/api/v1/missions", { headers: h, noCookies: true })).body.missions;
    expect(list.map((m: { id: string; status: string }) => [m.id, m.status]).sort()).toEqual([
      ["mis_done00000001", "completed"],
      ["mis_run000000001", "failed"],
    ]);
    const rep = await t.client.get("/api/v1/missions/mis_done00000001/report", { headers: h, noCookies: true });
    expect(rep.body.report.type).toBe("smart_purchase");
    expect((await t.s.repo.listAudit({}))[0]).toMatchObject({ action: "auth.login", detail: { method: "email" } });
    expect(await t.s.repo.ipBlocked("203.0.113.9")).toBe(true);
    // new rows continue after the imported ids
    await t.s.repo.audit("test.after", null, null, null, null);
    const ids = (await t.s.repo.listAudit({})).map((a) => a.id);
    expect(ids[0]).toBeGreaterThan(ids[1]!);
  });

  it("without --upload-dir screenshots are skipped (with a note)", async () => {
    const c = convertSqlite(await legacyDb());
    expect(c.tables.find((t) => t.name === "uploads")!.rows).toHaveLength(0);
    expect(c.notes.join(" ")).toContain("screenshot tidak dipindahkan");
  });
});
