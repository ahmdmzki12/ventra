import { getTableConfig } from "drizzle-orm/mysql-core";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, migrate, splitStatements } from "../src/db/client.js";
import { Repo } from "../src/db/repo.js";
import { allTables, events, missions } from "../src/db/schema.js";
import { useTestDb } from "./helpers.js";

const tdb = useTestDb();

describe("database schema", () => {
  it("migrations are recorded and running them again changes nothing", async () => {
    expect(await migrate(tdb.pool())).toEqual([]);
    const [rows] = await tdb.pool().query("SELECT id FROM schema_migrations ORDER BY id");
    expect((rows as { id: string }[]).map((r) => r.id)).toEqual(MIGRATIONS.map((m) => m.id));
  });

  it("the Drizzle schema matches the SQL migrations column for column", async () => {
    for (const table of Object.values(allTables)) {
      const cfg = getTableConfig(table);
      const [rows] = await tdb
        .pool()
        .query("SELECT COLUMN_NAME AS c, IS_NULLABLE AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION", [
          cfg.name,
        ]);
      const inDb = Object.fromEntries((rows as { c: string; n: string }[]).map((r) => [r.c, r.n === "YES"]));
      const inCode = Object.fromEntries(cfg.columns.map((c) => [c.name, !c.notNull]));
      expect(inCode, cfg.name).toEqual(inDb);
    }
  });

  it("every statement in the migration ends cleanly (the splitter finds them all)", () => {
    const stmts = splitStatements(MIGRATIONS[0]!.sql);
    expect(stmts).toHaveLength(Object.keys(allTables).length);
    for (const s of stmts) expect(s.startsWith("CREATE TABLE IF NOT EXISTS")).toBe(true);
  });

  it("deleting an account removes its sessions, missions and their events (foreign keys cascade)", async () => {
    const repo = new Repo(tdb.db());
    const uid = await repo.createUser({ email: "x@example.com", pwHash: null });
    await repo.createSession(uid, "a".repeat(64), 1);
    const now = new Date();
    await tdb.db().insert(missions).values({ id: "mis_test", owner: uid, type: "smart_purchase", status: "draft", input: { a: 1 }, createdAt: now, updatedAt: now });
    await tdb.db().insert(events).values({ missionId: "mis_test", type: "mission_created", at: now, payload: { type: "smart_purchase" } });
    expect(await repo.getUserByToken("a".repeat(64))).toBeDefined();
    await repo.deleteUser(uid);
    const counts = [];
    for (const t of ["sessions", "missions", "events"]) {
      const [rows] = await tdb.pool().query(`SELECT COUNT(*) AS n FROM ${t}`);
      counts.push(Number((rows as { n: number }[])[0]!.n));
    }
    expect(counts).toEqual([0, 0, 0]);
  });

  it("stores times in UTC and JSON as text that round-trips", async () => {
    const repo = new Repo(tdb.db());
    const uid = await repo.createUser({ email: "t@example.com", pwHash: null });
    const when = new Date("2026-03-01T23:30:00.123Z");
    await tdb.db().insert(missions).values({ id: "mis_t", owner: uid, type: "x", status: "draft", input: { harga: "Rp 1.500.000", list: [1, 2] }, createdAt: when, updatedAt: when });
    const [rows] = await tdb.pool().query("SELECT CAST(created_at AS CHAR) AS c, input FROM missions WHERE id = 'mis_t'");
    expect((rows as { c: string }[])[0]!.c).toBe("2026-03-01 23:30:00.123");
    const m = (await tdb.db().select().from(missions))[0]!;
    expect(m.createdAt.toISOString()).toBe(when.toISOString());
    expect(m.input).toEqual({ harga: "Rp 1.500.000", list: [1, 2] });
  });

  it("ADMIN_EMAILS grants the role to listed accounts and takes it from the others", async () => {
    const repo = new Repo(tdb.db());
    await repo.createUser({ email: "boss@example.com", pwHash: null });
    await repo.createUser({ email: "old@example.com", pwHash: null });
    await repo.setRole("old@example.com", "admin");
    const r = await repo.syncAdmins(["boss@example.com"]);
    expect(r.granted.map((u) => u.email)).toEqual(["boss@example.com"]);
    expect(r.revoked.map((u) => u.email)).toEqual(["old@example.com"]);
    expect((await repo.getUserByEmail("old@example.com"))?.role).toBe("user");
    expect(await repo.syncAdmins([])).toEqual({ granted: [], revoked: [] }); // empty list = leave roles alone
  });
});
