import { bigint, boolean, char, customType, datetime, int, mysqlTable, text, varchar } from "drizzle-orm/mysql-core";

// Mirrors migrations/0001_init.ts. test/db.test.ts fails if the two drift apart.
// All times are UTC (datetime(3)). JSON is stored as LONGTEXT so it behaves the same on MariaDB (Hostinger) and MySQL.

const ts = (name: string) => datetime(name, { mode: "date", fsp: 3 });

const jsonText = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => "longtext",
    toDriver: (v) => JSON.stringify(v),
    fromDriver: (v) => JSON.parse(v) as T,
  })(name);

export const users = mysqlTable("users", {
  id: varchar("id", { length: 32 }).primaryKey(),
  email: varchar("email", { length: 254 }).notNull(),
  pwHash: varchar("pw_hash", { length: 255 }),
  plan: varchar("plan", { length: 16 }).notNull().default("free"),
  isGuest: boolean("is_guest").notNull().default(false),
  role: varchar("role", { length: 16 }).notNull().default("user"),
  name: varchar("name", { length: 80 }),
  goal: varchar("goal", { length: 16 }),
  emailVerified: boolean("email_verified").notNull().default(false),
  verifyHash: char("verify_hash", { length: 64 }),
  verifyExpires: ts("verify_expires"),
  verifySentAt: ts("verify_sent_at"),
  resetHash: char("reset_hash", { length: 64 }),
  resetExpires: ts("reset_expires"),
  resetSentAt: ts("reset_sent_at"),
  createdAt: ts("created_at").notNull(),
  onboardedAt: ts("onboarded_at"),
  lastLoginAt: ts("last_login_at"),
  createdIp: varchar("created_ip", { length: 64 }),
  lastIp: varchar("last_ip", { length: 64 }),
  lang: varchar("lang", { length: 2 }),
});

export const sessions = mysqlTable("sessions", {
  tokenHash: char("token_hash", { length: 64 }).primaryKey(),
  userId: varchar("user_id", { length: 32 }).notNull(),
  createdAt: ts("created_at").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const missions = mysqlTable("missions", {
  id: varchar("id", { length: 32 }).primaryKey(),
  owner: varchar("owner", { length: 32 }).notNull(),
  type: varchar("type", { length: 32 }).notNull(),
  status: varchar("status", { length: 32 }).notNull(),
  input: jsonText<Record<string, unknown>>("input").notNull(),
  failureReason: text("failure_reason"),
  question: jsonText<Record<string, unknown>>("question"),
  createdAt: ts("created_at").notNull(),
  updatedAt: ts("updated_at").notNull(),
  startedAt: ts("started_at"),
  runAttempts: int("run_attempts").notNull().default(0),
  leaseOwner: varchar("lease_owner", { length: 32 }),
  leaseUntil: ts("lease_until"),
});

export const events = mysqlTable("events", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  missionId: varchar("mission_id", { length: 32 }).notNull(),
  type: varchar("type", { length: 64 }).notNull(),
  at: ts("at").notNull(),
  payload: jsonText<Record<string, unknown>>("payload").notNull(),
});

export const evidence = mysqlTable("evidence", {
  seq: bigint("seq", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  missionId: varchar("mission_id", { length: 32 }).notNull(),
  id: varchar("id", { length: 64 }).notNull(),
  data: jsonText<Record<string, unknown>>("data").notNull(),
});

export const reports = mysqlTable("reports", {
  missionId: varchar("mission_id", { length: 32 }).primaryKey(),
  content: jsonText<Record<string, unknown>>("content").notNull(),
  validation: jsonText<Record<string, unknown>>("validation").notNull(),
  createdAt: ts("created_at").notNull(),
});

export const auditLog = mysqlTable("audit_log", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  at: ts("at").notNull(),
  actorId: varchar("actor_id", { length: 32 }),
  actorEmail: varchar("actor_email", { length: 254 }),
  action: varchar("action", { length: 64 }).notNull(),
  targetId: varchar("target_id", { length: 32 }),
  targetEmail: varchar("target_email", { length: 254 }),
  detail: jsonText<Record<string, unknown>>("detail"),
  ip: varchar("ip", { length: 64 }),
});

export const errorLog = mysqlTable("error_log", {
  id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
  at: ts("at").notNull(),
  source: varchar("source", { length: 32 }).notNull(),
  missionId: varchar("mission_id", { length: 32 }),
  userId: varchar("user_id", { length: 32 }),
  message: varchar("message", { length: 500 }).notNull(),
});

export const ipBlocks = mysqlTable("ip_blocks", {
  ip: varchar("ip", { length: 64 }).primaryKey(),
  reason: varchar("reason", { length: 200 }),
  createdAt: ts("created_at").notNull(),
  createdBy: varchar("created_by", { length: 254 }),
});

export const uploads = mysqlTable("uploads", {
  id: varchar("id", { length: 32 }).primaryKey(),
  owner: varchar("owner", { length: 32 }).notNull(),
  path: varchar("path", { length: 512 }).notNull(),
  mime: varchar("mime", { length: 32 }).notNull(),
  bytes: int("bytes", { unsigned: true }).notNull(),
  sha256: char("sha256", { length: 64 }).notNull(),
  createdAt: ts("created_at").notNull(),
  expiresAt: ts("expires_at").notNull(),
});

export const allTables = { users, sessions, missions, events, evidence, reports, auditLog, errorLog, ipBlocks, uploads };

export type User = typeof users.$inferSelect;
export type Mission = typeof missions.$inferSelect;
export type Upload = typeof uploads.$inferSelect;
