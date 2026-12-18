import { and, desc, eq, gte, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import { newId } from "../lib/crypto.js";
import type { Db } from "./client.js";
import { auditLog, errorLog, ipBlocks, missions, sessions, uploads, users, type User } from "./schema.js";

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

  async setName(id: string, name: string) {
    await this.db.update(users).set({ name }).where(eq(users.id, id));
  }

  async completeOnboarding(id: string, goal: string | null) {
    await this.db
      .update(users)
      .set({ onboardedAt: sql`COALESCE(${users.onboardedAt}, ${now()})`, goal })
      .where(eq(users.id, id));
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

  async listAudit(o: { action?: string; userId?: string; limit?: number } = {}) {
    const w = [];
    if (o.action) w.push(sql`${auditLog.action} LIKE ${o.action + "%"}`);
    if (o.userId) w.push(sql`(${auditLog.actorId} = ${o.userId} OR ${auditLog.targetId} = ${o.userId})`);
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

  async listErrors(limit = 50) {
    return this.db.select().from(errorLog).orderBy(desc(errorLog.id)).limit(limit);
  }
}
