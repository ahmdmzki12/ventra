import { curLang, type Lang } from "../lib/i18n.js";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Pool } from "mysql2/promise";
import { newId } from "../lib/crypto.js";
import type { Db } from "./client.js";
import type { Status } from "../pipeline/state.js";
import { auditLog, errorLog, events, evidence, ipBlocks, missions, reports, sessions, uploads, users, type Mission, type User } from "./schema.js";

const now = () => new Date();
const addMs = (d: Date, ms: number) => new Date(d.getTime() + ms);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** First moment of the current month, UTC (monthly quota resets then, as in the Python version). */
export function monthStartUtc(d = now()): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export interface ActorRef {
  id?: string | null;
  email?: string | null;
}

export class Repo {
  constructor(readonly db: Db) {}

  /** Runs fn while holding a MySQL named lock: one at a time across every app process (e.g. deciding an action). */
  async withLock<T>(name: string, fn: () => Promise<T>, timeoutS = 10): Promise<T> {
    const pool = (this.db as unknown as { $client: Pool }).$client;
    const conn = await pool.getConnection();
    try {
      const [rows] = await conn.query("SELECT GET_LOCK(?, ?) AS ok", [name, timeoutS]);
      if ((rows as { ok: number }[])[0]?.ok !== 1) throw new Error(`lock ${name} busy`);
      try {
        return await fn();
      } finally {
        await conn.query("SELECT RELEASE_LOCK(?)", [name]);
      }
    } finally {
      conn.release();
    }
  }

  // ---------------- users ----------------
  async createUser(o: { email: string; pwHash: string | null; isGuest?: boolean; name?: string | null; verified?: boolean; ip?: string | null }) {
    const id = newId("usr");
    await this.db.insert(users).values({
      id,
      email: o.email,
      pwHash: o.pwHash,
      isGuest: o.isGuest ?? false,
      name: o.name ?? null,
      emailVerified: o.verified ?? true,
      createdAt: now(),
      createdIp: o.ip ?? null,
      lastIp: o.ip ?? null,
      lang: curLang(),
    });
    return id;
  }

  async getUser(id: string): Promise<User | undefined> {
    return (await this.db.select().from(users).where(eq(users.id, id)).limit(1))[0];
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    return (await this.db.select().from(users).where(eq(users.email, email)).limit(1))[0];
  }

  async getUserByVerifyHash(h: string) {
    return (await this.db.select().from(users).where(eq(users.verifyHash, h)).limit(1))[0];
  }

  async getUserByResetHash(h: string) {
    return (await this.db.select().from(users).where(eq(users.resetHash, h)).limit(1))[0];
  }

  async setVerifyToken(id: string, hash: string, hours: number) {
    const t = now();
    await this.db.update(users).set({ verifyHash: hash, verifyExpires: addMs(t, hours * HOUR), verifySentAt: t }).where(eq(users.id, id));
  }

  async markVerified(id: string) {
    await this.db.update(users).set({ emailVerified: true, verifyHash: null, verifyExpires: null }).where(eq(users.id, id));
  }

  async setResetToken(id: string, hash: string, minutes: number) {
    const t = now();
    await this.db.update(users).set({ resetHash: hash, resetExpires: addMs(t, minutes * 60_000), resetSentAt: t }).where(eq(users.id, id));
  }

  /** New password: clears the reset token (single use), proves the email, and signs the account out everywhere. */
  async setPassword(id: string, pwHash: string) {
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ pwHash, resetHash: null, resetExpires: null, emailVerified: true, verifyHash: null }).where(eq(users.id, id));
      await tx.delete(sessions).where(eq(sessions.userId, id));
    });
  }

  async touchLogin(id: string, ip: string | null) {
    await this.db.update(users).set({ lastLoginAt: now(), lastIp: ip }).where(eq(users.id, id));
  }

  async setLang(id: string, lang: Lang) {
    await this.db.update(users).set({ lang }).where(eq(users.id, id));
  }

  async setName(id: string, name: string) {
    await this.db.update(users).set({ name }).where(eq(users.id, id));
  }

  async saveOnboardingGoal(id: string, goal: string | null) {
    await this.db.update(users).set({ goal }).where(and(eq(users.id, id), isNull(users.onboardedAt)));
  }

  async completeOnboarding(id: string, goal: string | null): Promise<boolean> {
    const [result] = await this.db
      .update(users)
      .set({ onboardedAt: now(), goal })
      .where(and(eq(users.id, id), isNull(users.onboardedAt)));
    return result.affectedRows > 0;
  }

  async setRole(email: string, role: "admin" | "user"): Promise<number> {
    const [r] = await this.db.update(users).set({ role }).where(and(eq(users.email, email), eq(users.isGuest, false)));
    return r.affectedRows;
  }

  async setPlan(email: string, plan: string): Promise<number> {
    const [r] = await this.db.update(users).set({ plan }).where(and(eq(users.email, email), eq(users.isGuest, false)));
    return r.affectedRows;
  }

  /** With ADMIN_EMAILS set, it is the list of admins: listed accounts become admin, the others lose the role. */
  async syncAdmins(emails: string[]): Promise<{ granted: User[]; revoked: User[] }> {
    if (!emails.length) return { granted: [], revoked: [] };
    const current = await this.db.select().from(users).where(eq(users.role, "admin"));
    const listed = await this.db.select().from(users).where(and(inArray(users.email, emails), eq(users.isGuest, false)));
    const granted = listed.filter((u) => u.role !== "admin");
    const revoked = current.filter((u) => !emails.includes(u.email));
    if (granted.length) await this.db.update(users).set({ role: "admin" }).where(inArray(users.id, granted.map((u) => u.id)));
    if (revoked.length) await this.db.update(users).set({ role: "user" }).where(inArray(users.id, revoked.map((u) => u.id)));
    return { granted, revoked };
  }

  /** Removes the account and everything it owns (foreign keys cascade). Returns upload files to delete from disk. */
  async deleteUser(id: string): Promise<string[]> {
    const paths = (await this.db.select({ path: uploads.path }).from(uploads).where(eq(uploads.owner, id))).map((r) => r.path);
    await this.db.delete(users).where(eq(users.id, id));
    return paths;
  }

  /** Missions (with their events, evidence, reports) and uploads; the account stays. */
  async deleteUserData(id: string): Promise<string[]> {
    const paths = (await this.db.select({ path: uploads.path }).from(uploads).where(eq(uploads.owner, id))).map((r) => r.path);
    await this.db.transaction(async (tx) => {
      await tx.delete(missions).where(eq(missions.owner, id));
      await tx.delete(uploads).where(eq(uploads.owner, id));
    });
    return paths;
  }

  // ---------------- sessions ----------------
  async createSession(userId: string, tokenHash: string, days: number) {
    const t = now();
    await this.db.insert(sessions).values({ tokenHash, userId, createdAt: t, expiresAt: addMs(t, days * DAY) });
  }

  async getUserByToken(tokenHash: string): Promise<User | undefined> {
    const rows = await this.db
      .select({ user: users, expiresAt: sessions.expiresAt })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    const r = rows[0];
    if (!r || r.expiresAt < now()) return undefined;
    return r.user;
  }

  async deleteSession(tokenHash: string) {
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }

  async revokeSessions(userId: string): Promise<number> {
    const [r] = await this.db.delete(sessions).where(eq(sessions.userId, userId));
    return r.affectedRows;
  }

  async deleteExpiredSessions(): Promise<number> {
    const [r] = await this.db.delete(sessions).where(lt(sessions.expiresAt, now()));
    return r.affectedRows;
  }

  // ---------------- guests / IPs ----------------
  async guestCountByIp(ip: string, days: number): Promise<number> {
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(users)
      .where(and(eq(users.isGuest, true), eq(users.createdIp, ip), gte(users.createdAt, addMs(now(), -days * DAY))));
    return Number(r?.n ?? 0);
  }

  async ipBlocked(ip: string | null | undefined): Promise<boolean> {
    if (!ip) return false;
    return (await this.db.select({ ip: ipBlocks.ip }).from(ipBlocks).where(eq(ipBlocks.ip, ip)).limit(1)).length > 0;
  }

  async addIpBlock(ip: string, reason: string | null, by: string | null) {
    await this.db
      .insert(ipBlocks)
      .values({ ip, reason, createdAt: now(), createdBy: by })
      .onDuplicateKeyUpdate({ set: { reason, createdAt: now(), createdBy: by } });
  }

  async removeIpBlock(ip: string): Promise<number> {
    const [r] = await this.db.delete(ipBlocks).where(eq(ipBlocks.ip, ip));
    return r.affectedRows;
  }

  // ---------------- quota ----------------
  async countStartedThisMonth(owner: string): Promise<number> {
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(missions)
      .where(and(eq(missions.owner, owner), gte(missions.startedAt, monthStartUtc())));
    return Number(r?.n ?? 0);
  }

  /** Missions a guest has really used: started and not failed (a failure caused by us does not cost the free try). */
  async countGuestMissions(owner: string): Promise<number> {
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(missions)
      .where(and(eq(missions.owner, owner), isNotNull(missions.startedAt), ne(missions.status, "failed")));
    return Number(r?.n ?? 0);
  }


  // ---------------- missions ----------------
  async createMission(owner: string, type: string, input: Record<string, unknown>): Promise<Mission> {
    const id = newId("mis");
    const t = now();
    await this.db.insert(missions).values({ id, owner, type, status: "draft", input, createdAt: t, updatedAt: t });
    await this.addEvent(id, "mission_created", { type });
    return (await this.getMissionAny(id))!;
  }

  async getMission(owner: string, id: string): Promise<Mission | undefined> {
    return (await this.db.select().from(missions).where(and(eq(missions.id, id), eq(missions.owner, owner))).limit(1))[0];
  }

  async getMissionAny(id: string): Promise<Mission | undefined> {
    return (await this.db.select().from(missions).where(eq(missions.id, id)).limit(1))[0];
  }

  async listMissions(owner: string, limit = 50): Promise<Mission[]> {
    return this.db.select().from(missions).where(eq(missions.owner, owner)).orderBy(desc(missions.createdAt)).limit(limit);
  }

  async updateInput(id: string, input: Record<string, unknown>) {
    await this.db.update(missions).set({ input, updatedAt: now() }).where(eq(missions.id, id));
  }

  /** Atomic compare-and-set; true if the transition was applied (and a status_<to> event written). */
  async trySetStatus(
    id: string,
    from: readonly Status[],
    to: Status,
    o: { reason?: string | null; question?: Record<string, unknown> | null } = {},
  ): Promise<boolean> {
    const set: Partial<typeof missions.$inferInsert> = { status: to, failureReason: o.reason ?? null, question: o.question ?? null, updatedAt: now() };
    // a mission that stops running gives its lease back
    if (!["planning", "running", "validating"].includes(to)) Object.assign(set, { leaseOwner: null, leaseUntil: null });
    const [r] = await this.db
      .update(missions)
      .set(set)
      .where(and(eq(missions.id, id), inArray(missions.status, [...from])));
    if (r.affectedRows) await this.addEvent(id, `status_${to}`, { reason: o.reason ?? null });
    return r.affectedRows > 0;
  }

  async markStarted(id: string) {
    await this.db
      .update(missions)
      .set({ startedAt: sql`coalesce(${missions.startedAt}, ${now()})` })
      .where(eq(missions.id, id));
  }

  /** failed -> planning: keeps input and started_at (no extra quota), clears the failure and the restart counter. */
  async resetForRetry(id: string): Promise<boolean> {
    const [r] = await this.db
      .update(missions)
      .set({ status: "planning", failureReason: null, question: null, runAttempts: 0, leaseOwner: null, leaseUntil: null, updatedAt: now() })
      .where(and(eq(missions.id, id), eq(missions.status, "failed")));
    if (r.affectedRows) await this.addEvent(id, "mission_retry", {});
    return r.affectedRows > 0;
  }

  // ---------------- mission queue (leases) ----------------
  /** Missions waiting for a worker: planning without a live lease, oldest first. */
  async queuedMissionIds(limit: number): Promise<string[]> {
    const rows = await this.db
      .select({ id: missions.id })
      .from(missions)
      .where(and(eq(missions.status, "planning"), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, now()))))
      .orderBy(asc(missions.updatedAt))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  /** Takes the lease if nobody holds a live one. Counts the attempt. */
  async claimMission(id: string, owner: string, leaseMs: number): Promise<boolean> {
    const t = now();
    const [r] = await this.db
      .update(missions)
      .set({ leaseOwner: owner, leaseUntil: addMs(t, leaseMs), runAttempts: sql`${missions.runAttempts} + 1` })
      .where(and(eq(missions.id, id), eq(missions.status, "planning"), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, t))));
    return r.affectedRows > 0;
  }

  /** Extends the leases this process holds; returns the ids it still holds (a lost lease means: stop working). */
  async renewLeases(owner: string, ids: string[], leaseMs: number): Promise<Set<string>> {
    if (!ids.length) return new Set();
    await this.db
      .update(missions)
      .set({ leaseUntil: addMs(now(), leaseMs) })
      .where(and(inArray(missions.id, ids), eq(missions.leaseOwner, owner), inArray(missions.status, ["planning", "running", "validating"])));
    const rows = await this.db
      .select({ id: missions.id })
      .from(missions)
      .where(and(inArray(missions.id, ids), eq(missions.leaseOwner, owner), inArray(missions.status, ["planning", "running", "validating"])));
    return new Set(rows.map((r) => r.id));
  }

  /** Running/validating missions whose worker disappeared (lease expired). */
  async orphanedMissions(): Promise<Mission[]> {
    return this.db
      .select()
      .from(missions)
      .where(and(inArray(missions.status, ["running", "validating"]), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, now()))));
  }

  /** An orphaned mission goes back to the queue and runs again from the start (evidence is rebuilt). */
  async requeueOrphan(id: string, fromStatus: Status): Promise<boolean> {
    const [r] = await this.db
      .update(missions)
      .set({ status: "planning", leaseOwner: null, leaseUntil: null, updatedAt: now() })
      .where(and(eq(missions.id, id), eq(missions.status, fromStatus), or(isNull(missions.leaseUntil), lt(missions.leaseUntil, now()))));
    if (r.affectedRows) await this.addEvent(id, "mission_restarted", { reason: "server restarted while the mission was running" });
    return r.affectedRows > 0;
  }

  async releaseLease(id: string, owner: string) {
    await this.db.update(missions).set({ leaseOwner: null, leaseUntil: null }).where(and(eq(missions.id, id), eq(missions.leaseOwner, owner)));
  }

  // ---------------- events / evidence / reports ----------------
  async addEvent(missionId: string, type: string, payload: Record<string, unknown> = {}) {
    await this.db.insert(events).values({ missionId, type, at: now(), payload });
  }

  async listEvents(missionId: string, after = 0, limit = 500) {
    const rows = await this.db
      .select()
      .from(events)
      .where(and(eq(events.missionId, missionId), gt(events.id, after)))
      .orderBy(asc(events.id))
      .limit(limit);
    return rows.map((r) => ({ id: r.id, type: r.type, at: r.at.toISOString(), payload: r.payload }));
  }

  async addEvidence(missionId: string, id: string, data: Record<string, unknown>) {
    await this.db.insert(evidence).values({ missionId, id, data }).onDuplicateKeyUpdate({ set: { data } });
  }

  async clearEvidence(missionId: string) {
    await this.db.delete(evidence).where(eq(evidence.missionId, missionId));
  }

  async listEvidence(missionId: string): Promise<Record<string, unknown>[]> {
    const rows = await this.db.select({ data: evidence.data }).from(evidence).where(eq(evidence.missionId, missionId)).orderBy(asc(evidence.seq));
    return rows.map((r) => r.data);
  }

  async saveReport(missionId: string, content: Record<string, unknown>, validation: Record<string, unknown>) {
    await this.db
      .insert(reports)
      .values({ missionId, content, validation, createdAt: now() })
      .onDuplicateKeyUpdate({ set: { content, validation, createdAt: now() } });
  }

  async getReport(missionId: string) {
    const r = (await this.db.select().from(reports).where(eq(reports.missionId, missionId)).limit(1))[0];
    return r ? { report: r.content, validation: r.validation } : null;
  }

  // ---------------- uploads ----------------
  async addUpload(o: { owner: string; path: string; mime: string; bytes: number; sha256: string; retentionDays: number }) {
    const id = newId("upl");
    const t = now();
    await this.db.insert(uploads).values({
      id,
      owner: o.owner,
      path: o.path,
      mime: o.mime,
      bytes: o.bytes,
      sha256: o.sha256,
      createdAt: t,
      expiresAt: addMs(t, o.retentionDays * DAY),
    });
    return id;
  }

  async getUpload(owner: string, id: string) {
    return (await this.db.select().from(uploads).where(and(eq(uploads.id, id), eq(uploads.owner, owner))).limit(1))[0];
  }

  async expiredUploads() {
    return this.db.select().from(uploads).where(lt(uploads.expiresAt, now()));
  }

  async deleteUploadRow(id: string) {
    await this.db.delete(uploads).where(eq(uploads.id, id));
  }

  // ---------------- logs (append-only; nothing in the app deletes them) ----------------
  async audit(action: string, actor: ActorRef | null, target: ActorRef | null, detail: Record<string, unknown> | null, ip: string | null) {
    await this.db.insert(auditLog).values({
      at: now(),
      actorId: actor?.id ?? null,
      actorEmail: actor?.email?.slice(0, 254) ?? null,
      action,
      targetId: target?.id ?? null,
      targetEmail: target?.email?.slice(0, 254) ?? null,
      detail: detail && Object.keys(detail).length ? detail : null,
      ip,
    });
  }

  async listAudit(o: { action?: string; q?: string; userId?: string; before?: number; limit?: number } = {}) {
    const w = [];
    if (o.action) w.push(sql`${auditLog.action} LIKE ${likeStart(o.action)}`);
    if (o.q) {
      const q = likeAny(o.q);
      w.push(sql`(${auditLog.actorEmail} LIKE ${q} OR ${auditLog.targetEmail} LIKE ${q} OR ${auditLog.ip} LIKE ${q})`);
    }
    if (o.userId) w.push(sql`(${auditLog.actorId} = ${o.userId} OR ${auditLog.targetId} = ${o.userId})`);
    if (o.before) w.push(lt(auditLog.id, o.before));
    return this.db
      .select()
      .from(auditLog)
      .where(w.length ? and(...w) : undefined)
      .orderBy(desc(auditLog.id))
      .limit(o.limit ?? 50);
  }

  async logError(source: string, message: string, missionId: string | null = null, userId: string | null = null) {
    await this.db.insert(errorLog).values({ at: now(), source, missionId, userId, message: String(message).slice(0, 500) });
  }

  async listErrors(o: { before?: number; limit?: number } = {}) {
    return this.db
      .select({
        id: errorLog.id,
        at: errorLog.at,
        source: errorLog.source,
        mission_id: errorLog.missionId,
        user_id: errorLog.userId,
        message: errorLog.message,
        user_email: users.email,
      })
      .from(errorLog)
      .leftJoin(users, eq(users.id, errorLog.userId))
      .where(o.before ? lt(errorLog.id, o.before) : undefined)
      .orderBy(desc(errorLog.id))
      .limit(o.limit ?? 50);
  }

  // ---------------- admin ----------------
  async setPlanById(id: string, plan: string) {
    await this.db.update(users).set({ plan }).where(eq(users.id, id));
  }

  async countMissions(owner: string): Promise<number> {
    const [r] = await this.db.select({ n: sql<number>`count(*)` }).from(missions).where(eq(missions.owner, owner));
    return Number(r?.n ?? 0);
  }

  async adminUsers(o: { q?: string; kind?: string; offset?: number; limit?: number }) {
    const w = [];
    if (o.q) {
      const q = likeAny(o.q);
      w.push(sql`(${users.email} LIKE ${q} OR ${users.name} LIKE ${q} OR ${users.createdIp} LIKE ${q} OR ${users.lastIp} LIKE ${q})`);
    }
    const kinds: Record<string, ReturnType<typeof and>> = {
      verified: and(eq(users.isGuest, false), eq(users.emailVerified, true)),
      unverified: eq(users.emailVerified, false),
      guest: eq(users.isGuest, true),
      admin: eq(users.role, "admin"),
      pro: and(eq(users.plan, "pro"), eq(users.isGuest, false)),
      team: and(eq(users.plan, "team"), eq(users.isGuest, false)),
    };
    if (o.kind && kinds[o.kind]) w.push(kinds[o.kind]!);
    const where = w.length ? and(...w) : undefined;
    const [t] = await this.db.select({ n: sql<number>`count(*)` }).from(users).where(where);
    const rows = await this.db
      .select({ user: users, missions: sql<number>`(select count(*) from missions m where m.owner = ${users.id})` })
      .from(users)
      .where(where)
      .orderBy(desc(users.createdAt))
      .limit(o.limit ?? 25)
      .offset(o.offset ?? 0);
    return { total: Number(t?.n ?? 0), rows: rows.map((r) => ({ ...r.user, missions: Number(r.missions) })) };
  }

  async adminMissions(o: { status?: string; q?: string; offset?: number; limit?: number }) {
    const w = [];
    if (o.status) w.push(eq(missions.status, o.status));
    if (o.q) {
      const q = likeAny(o.q);
      w.push(sql`(${users.email} LIKE ${q} OR ${missions.input} LIKE ${q} OR ${missions.id} LIKE ${q})`);
    }
    const where = w.length ? and(...w) : undefined;
    const [t] = await this.db.select({ n: sql<number>`count(*)` }).from(missions).leftJoin(users, eq(users.id, missions.owner)).where(where);
    const rows = await this.db
      .select({ mission: missions, ownerEmail: users.email })
      .from(missions)
      .leftJoin(users, eq(users.id, missions.owner))
      .where(where)
      .orderBy(desc(missions.createdAt))
      .limit(o.limit ?? 25)
      .offset(o.offset ?? 0);
    return { total: Number(t?.n ?? 0), rows };
  }

  async adminStats() {
    const t = now();
    const day = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
    const month = monthStartUtc(t);
    const one = async (q: ReturnType<typeof sql>) => {
      const [rows] = (await this.db.execute(q)) as unknown as [Record<string, unknown>[]];
      return Number(Object.values(rows[0] ?? {})[0] ?? 0);
    };
    const group = async (q: ReturnType<typeof sql>) => {
      const [rows] = (await this.db.execute(q)) as unknown as [{ k: string; n: number }[]];
      return Object.fromEntries(rows.map((r) => [r.k, Number(r.n)]));
    };
    return {
      users: await one(sql`select count(*) from users where is_guest = 0`),
      guests: await one(sql`select count(*) from users where is_guest = 1`),
      unverified: await one(sql`select count(*) from users where email_verified = 0`),
      admins: await one(sql`select count(*) from users where role = 'admin'`),
      new_users_today: await one(sql`select count(*) from users where created_at >= ${day} and is_guest = 0`),
      missions: await one(sql`select count(*) from missions`),
      missions_today: await one(sql`select count(*) from missions where created_at >= ${day}`),
      missions_month: await one(sql`select count(*) from missions where started_at >= ${month}`),
      by_status: await group(sql`select status as k, count(*) as n from missions group by status`),
      plans: await group(sql`select plan as k, count(*) as n from users where is_guest = 0 group by plan`),
      errors_today: await one(sql`select count(*) from error_log where at >= ${day}`),
      guests_today: await one(sql`select count(*) from users where is_guest = 1 and created_at >= ${day}`),
      blocked_ips: await one(sql`select count(*) from ip_blocks`),
      logins_today: await one(sql`select count(*) from audit_log where action = 'auth.login' and at >= ${day}`),
      failed_logins_today: await one(sql`select count(*) from audit_log where action = 'auth.login_failed' and at >= ${day}`),
    };
  }

  async listIpBlocks() {
    return this.db.select().from(ipBlocks).orderBy(desc(ipBlocks.createdAt));
  }

  /** Guest accounts grouped by the IP that created them (spot abuse, block or clean up). */
  async guestIps(limit = 50) {
    const [rows] = (await this.db.execute(sql`
      select u.created_ip as ip, count(*) as guests, max(u.created_at) as last_at,
        (select count(*) from missions m join users g on g.id = m.owner where g.is_guest = 1 and g.created_ip = u.created_ip) as missions,
        exists(select 1 from ip_blocks b where b.ip = u.created_ip) as blocked
      from users u where u.is_guest = 1 and u.created_ip is not null
      group by u.created_ip order by last_at desc limit ${limit}`)) as unknown as [
      { ip: string; guests: number; last_at: Date | string; missions: number; blocked: number }[],
    ];
    return rows.map((r) => ({
      ip: r.ip,
      guests: Number(r.guests),
      last_at: r.last_at instanceof Date ? r.last_at.toISOString() : new Date(String(r.last_at).replace(" ", "T") + "Z").toISOString(),
      missions: Number(r.missions),
      blocked: !!Number(r.blocked),
    }));
  }

  async guestIds(o: { olderDays?: number | null; ip?: string | null; withoutMissions?: boolean }): Promise<string[]> {
    const w = [eq(users.isGuest, true)];
    if (o.olderDays !== undefined && o.olderDays !== null) w.push(lt(users.createdAt, addMs(now(), -o.olderDays * DAY)));
    if (o.ip) w.push(eq(users.createdIp, o.ip));
    if (o.withoutMissions) w.push(sql`not exists(select 1 from missions m where m.owner = ${users.id})`);
    return (await this.db.select({ id: users.id }).from(users).where(and(...w))).map((r) => r.id);
  }
}

/** LIKE patterns with the user's text taken literally (% and _ escaped). */
const esc = (v: string) => v.replace(/[\\%_]/g, (c) => "\\" + c);
const likeAny = (v: string) => `%${esc(v)}%`;
const likeStart = (v: string) => `${esc(v)}%`;
