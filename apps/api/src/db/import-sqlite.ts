// Moves the data of the old Python app (SQLite, backend/data/ventra.db) into the MySQL schema of this app.
// Pure conversion here; the command line lives in src/import-sqlite.ts.
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2";

export interface Table {
  name: string;
  cols: string[];
  rows: unknown[][];
}

export interface Converted {
  tables: Table[];
  /** Upload files to copy: [old path (relative to the old backend folder), new path] */
  files: [string, string][];
  notes: string[];
}

type Row = Record<string, unknown>;

/** Old ISO text ("2026-12-17T02:09:17.721021+00:00") to Date (UTC); null stays null. */
export function toDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim().replace(" ", "T");
  // JavaScript keeps milliseconds only: cut microseconds, and treat a time without zone as UTC (the old app wrote UTC)
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  const d = m ? new Date(m[1] + (m[2] ? m[2].slice(0, 4) : "") + (m[3] ?? "Z")) : new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error(`waktu tidak terbaca: ${s}`);
  return d;
}

const bool = (v: unknown) => (v === null || v === undefined ? 0 : Number(v) ? 1 : 0);
/** JSON columns are stored as text in both databases; re-encode to be sure it is valid. */
const json = (v: unknown, nullable = false): string | null => {
  if (v === null || v === undefined || v === "") return nullable ? null : "{}";
  try {
    return JSON.stringify(JSON.parse(String(v)));
  } catch {
    return nullable ? null : "{}";
  }
};
const str = (v: unknown, max: number) => (v === null || v === undefined ? null : String(v).slice(0, max));

const IN_PROGRESS = new Set(["planning", "running", "validating"]);

export function convertSqlite(file: string, o: { uploadDir?: string | null; now?: Date } = {}): Converted {
  const db = new DatabaseSync(file, { readOnly: true });
  const now = o.now ?? new Date();
  const notes: string[] = [];
  const has = (t: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const all = (sql: string): Row[] => db.prepare(sql).all() as Row[];
  const cols = (t: string) => new Set((db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));
  try {
    if (!has("users") || !has("missions")) throw new Error("Ini bukan database Ventra lama (tabel users/missions tidak ada).");
    const uc = cols("users");
    const get = (r: Row, k: string) => (uc.has(k) ? r[k] : null);

    const users = all("SELECT * FROM users ORDER BY created_at");
    const userIds = new Set(users.map((u) => String(u.id)));
    const tUsers: Table = {
      name: "users",
      cols: [
        "id", "email", "pw_hash", "plan", "is_guest", "role", "name", "goal", "email_verified",
        "verify_hash", "verify_expires", "verify_sent_at", "reset_hash", "reset_expires", "reset_sent_at",
        "created_at", "onboarded_at", "last_login_at", "created_ip", "last_ip",
      ],
      rows: users.map((u) => [
        u.id, String(u.email).toLowerCase(), u.pw_hash ?? null, u.plan || "free", bool(u.is_guest), get(u, "role") || "user",
        str(get(u, "name"), 80), str(get(u, "goal"), 16), uc.has("email_verified") ? bool(u.email_verified) : 1,
        get(u, "verify_hash"), toDate(get(u, "verify_expires")), toDate(get(u, "verify_sent_at")),
        get(u, "reset_hash"), toDate(get(u, "reset_expires")), toDate(get(u, "reset_sent_at")),
        toDate(u.created_at), toDate(get(u, "onboarded_at")), toDate(get(u, "last_login_at")),
        str(get(u, "created_ip"), 64), str(get(u, "last_ip"), 64),
      ]),
    };

    // A mission that was running when the old server stopped cannot continue: it is marked failed (the owner can retry it)
    let stopped = 0;
    const missions = all("SELECT * FROM missions ORDER BY created_at").filter((m) => userIds.has(String(m.owner)));
    const missionIds = new Set(missions.map((m) => String(m.id)));
    const tMissions: Table = {
      name: "missions",
      cols: ["id", "owner", "type", "status", "input", "failure_reason", "question", "created_at", "updated_at", "started_at", "run_attempts"],
      rows: missions.map((m) => {
        let status = String(m.status);
        let reason = (m.failure_reason as string | null) ?? null;
        if (IN_PROGRESS.has(status)) {
          status = "failed";
          reason = "Misi terhenti saat Ventra pindah server. Tekan Coba lagi untuk menjalankannya ulang.";
          stopped++;
        }
        return [
          m.id, m.owner, m.type, status, json(m.input), reason, json(m.question, true),
          toDate(m.created_at), toDate(m.updated_at) ?? toDate(m.created_at), toDate(m.started_at), 0,
        ];
      }),
    };
    if (stopped) notes.push(`${stopped} misi yang sedang berjalan ditandai gagal (pemiliknya bisa menjalankan ulang).`);

    const byMission = (t: string, order: string) =>
      has(t) ? all(`SELECT * FROM ${t} ORDER BY ${order}`).filter((r) => missionIds.has(String(r.mission_id))) : [];
    const tEvents: Table = {
      name: "events",
      cols: ["id", "mission_id", "type", "at", "payload"],
      rows: byMission("events", "id").map((e) => [e.id, e.mission_id, str(e.type, 64), toDate(e.at), json(e.payload)]),
    };
    const tEvidence: Table = {
      name: "evidence",
      cols: ["mission_id", "id", "data"],
      rows: byMission("evidence", "rowid").map((e) => [e.mission_id, str(e.id, 64), json(e.data)]),
    };
    const tReports: Table = {
      name: "reports",
      cols: ["mission_id", "content", "validation", "created_at"],
      rows: byMission("reports", "created_at").map((r) => [r.mission_id, json(r.content), json(r.validation), toDate(r.created_at)]),
    };

    // Sessions are not moved: everyone signs in once more (passwords keep working; the hash format is the same).
    if (has("sessions")) notes.push("Sesi login tidak dipindahkan: pengguna cukup masuk lagi dengan sandi yang sama.");

    const files: [string, string][] = [];
    const uploads = has("uploads") ? all("SELECT * FROM uploads ORDER BY created_at").filter((u) => userIds.has(String(u.owner))) : [];
    const tUploads: Table = { name: "uploads", cols: ["id", "owner", "path", "mime", "bytes", "sha256", "created_at", "expires_at"], rows: [] };
    if (uploads.length && !o.uploadDir) {
      notes.push(`${uploads.length} screenshot tidak dipindahkan (tambahkan --upload-dir untuk ikut memindahkannya).`);
    } else {
      for (const u of uploads) {
        const target = join(o.uploadDir!, String(u.owner), basename(String(u.path)));
        files.push([String(u.path), target]);
        tUploads.rows.push([u.id, u.owner, target, u.mime, Number(u.bytes), u.sha256, toDate(u.created_at), toDate(u.expires_at)]);
      }
    }

    const tAudit: Table = {
      name: "audit_log",
      cols: ["id", "at", "actor_id", "actor_email", "action", "target_id", "target_email", "detail", "ip"],
      rows: has("audit_log")
        ? all("SELECT * FROM audit_log ORDER BY id").map((a) => [
            a.id, toDate(a.at), a.actor_id ?? null, str(a.actor_email, 254), str(a.action, 64), a.target_id ?? null, str(a.target_email, 254),
            json(a.detail, true), str(a.ip, 64),
          ])
        : [],
    };
    const tErrors: Table = {
      name: "error_log",
      cols: ["id", "at", "source", "mission_id", "user_id", "message"],
      rows: has("error_log")
        ? all("SELECT * FROM error_log ORDER BY id").map((e) => [e.id, toDate(e.at), str(e.source, 32), e.mission_id ?? null, e.user_id ?? null, str(e.message, 500)])
        : [],
    };
    const tIps: Table = {
      name: "ip_blocks",
      cols: ["ip", "reason", "created_at", "created_by"],
      rows: has("ip_blocks") ? all("SELECT * FROM ip_blocks").map((b) => [str(b.ip, 64), str(b.reason, 200), toDate(b.created_at) ?? now, str(b.created_by, 254)]) : [],
    };

    return { tables: [tUsers, tMissions, tEvents, tEvidence, tReports, tUploads, tAudit, tErrors, tIps], files, notes };
  } finally {
    db.close();
  }
}

/** INSERT statements (batches of 200 rows), escaped by mysql2 with UTC times. */
export function insertStatements(t: Table, batch = 200): string[] {
  const out: string[] = [];
  for (let i = 0; i < t.rows.length; i += batch) {
    out.push(mysql.format(`INSERT INTO ${t.name} (${t.cols.join(", ")}) VALUES ?`, [t.rows.slice(i, i + batch)] as never, false, "Z"));
  }
  return out;
}

/** A .sql file for phpMyAdmin (hPanel → Databases → phpMyAdmin → Import). The tables must already exist. */
export function toSqlFile(c: Converted): string {
  const lines = [
    "-- Ventra: data dari aplikasi lama (SQLite). Impor SETELAH aplikasi Node.js pernah berjalan sekali (tabel sudah dibuat).",
    "-- Database tujuan harus masih kosong.",
    "SET NAMES utf8mb4;",
    "SET time_zone = '+00:00';",
    "SET FOREIGN_KEY_CHECKS = 0;",
    "START TRANSACTION;",
  ];
  for (const t of c.tables) lines.push(...insertStatements(t).map((s) => s + ";"));
  lines.push("COMMIT;", "SET FOREIGN_KEY_CHECKS = 1;", "");
  return lines.join("\n");
}
