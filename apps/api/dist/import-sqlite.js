import {
  createPool,
  loadConfig,
  loadDotenv,
  migrate
} from "./chunk-NIH4PXZ3.js";

// src/import-sqlite.ts
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join as join2, relative, resolve } from "node:path";

// src/db/import-sqlite.ts
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2";
function toDate(v) {
  if (v === null || v === void 0 || v === "") return null;
  const s = String(v).trim().replace(" ", "T");
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  const d = m ? new Date(m[1] + (m[2] ? m[2].slice(0, 4) : "") + (m[3] ?? "Z")) : new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error(`waktu tidak terbaca: ${s}`);
  return d;
}
var bool = (v) => v === null || v === void 0 ? 0 : Number(v) ? 1 : 0;
var json = (v, nullable = false) => {
  if (v === null || v === void 0 || v === "") return nullable ? null : "{}";
  try {
    return JSON.stringify(JSON.parse(String(v)));
  } catch {
    return nullable ? null : "{}";
  }
};
var str = (v, max) => v === null || v === void 0 ? null : String(v).slice(0, max);
var IN_PROGRESS = /* @__PURE__ */ new Set(["planning", "running", "validating"]);
function convertSqlite(file, o = {}) {
  const db = new DatabaseSync(file, { readOnly: true });
  const now = o.now ?? /* @__PURE__ */ new Date();
  const notes = [];
  const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const all = (sql) => db.prepare(sql).all();
  const cols = (t) => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
  try {
    if (!has("users") || !has("missions")) throw new Error("Ini bukan database Ventra lama (tabel users/missions tidak ada).");
    const uc = cols("users");
    const get = (r, k) => uc.has(k) ? r[k] : null;
    const users = all("SELECT * FROM users ORDER BY created_at");
    const userIds = new Set(users.map((u) => String(u.id)));
    const tUsers = {
      name: "users",
      cols: [
        "id",
        "email",
        "pw_hash",
        "plan",
        "is_guest",
        "role",
        "name",
        "goal",
        "email_verified",
        "verify_hash",
        "verify_expires",
        "verify_sent_at",
        "reset_hash",
        "reset_expires",
        "reset_sent_at",
        "created_at",
        "onboarded_at",
        "last_login_at",
        "created_ip",
        "last_ip"
      ],
      rows: users.map((u) => [
        u.id,
        String(u.email).toLowerCase(),
        u.pw_hash ?? null,
        u.plan || "free",
        bool(u.is_guest),
        get(u, "role") || "user",
        str(get(u, "name"), 80),
        str(get(u, "goal"), 16),
        uc.has("email_verified") ? bool(u.email_verified) : 1,
        get(u, "verify_hash"),
        toDate(get(u, "verify_expires")),
        toDate(get(u, "verify_sent_at")),
        get(u, "reset_hash"),
        toDate(get(u, "reset_expires")),
        toDate(get(u, "reset_sent_at")),
        toDate(u.created_at),
        toDate(get(u, "onboarded_at")),
        toDate(get(u, "last_login_at")),
        str(get(u, "created_ip"), 64),
        str(get(u, "last_ip"), 64)
      ])
    };
    let stopped = 0;
    const missions = all("SELECT * FROM missions ORDER BY created_at").filter((m) => userIds.has(String(m.owner)));
    const missionIds = new Set(missions.map((m) => String(m.id)));
    const tMissions = {
      name: "missions",
      cols: ["id", "owner", "type", "status", "input", "failure_reason", "question", "created_at", "updated_at", "started_at", "run_attempts"],
      rows: missions.map((m) => {
        let status = String(m.status);
        let reason = m.failure_reason ?? null;
        if (IN_PROGRESS.has(status)) {
          status = "failed";
          reason = "Misi terhenti saat Ventra pindah server. Tekan Coba lagi untuk menjalankannya ulang.";
          stopped++;
        }
        return [
          m.id,
          m.owner,
          m.type,
          status,
          json(m.input),
          reason,
          json(m.question, true),
          toDate(m.created_at),
          toDate(m.updated_at) ?? toDate(m.created_at),
          toDate(m.started_at),
          0
        ];
      })
    };
    if (stopped) notes.push(`${stopped} misi yang sedang berjalan ditandai gagal (pemiliknya bisa menjalankan ulang).`);
    const byMission = (t, order) => has(t) ? all(`SELECT * FROM ${t} ORDER BY ${order}`).filter((r) => missionIds.has(String(r.mission_id))) : [];
    const tEvents = {
      name: "events",
      cols: ["id", "mission_id", "type", "at", "payload"],
      rows: byMission("events", "id").map((e) => [e.id, e.mission_id, str(e.type, 64), toDate(e.at), json(e.payload)])
    };
    const tEvidence = {
      name: "evidence",
      cols: ["mission_id", "id", "data"],
      rows: byMission("evidence", "rowid").map((e) => [e.mission_id, str(e.id, 64), json(e.data)])
    };
    const tReports = {
      name: "reports",
      cols: ["mission_id", "content", "validation", "created_at"],
      rows: byMission("reports", "created_at").map((r) => [r.mission_id, json(r.content), json(r.validation), toDate(r.created_at)])
    };
    if (has("sessions")) notes.push("Sesi login tidak dipindahkan: pengguna cukup masuk lagi dengan sandi yang sama.");
    const files = [];
    const uploads = has("uploads") ? all("SELECT * FROM uploads ORDER BY created_at").filter((u) => userIds.has(String(u.owner))) : [];
    const tUploads = { name: "uploads", cols: ["id", "owner", "path", "mime", "bytes", "sha256", "created_at", "expires_at"], rows: [] };
    if (uploads.length && !o.uploadDir) {
      notes.push(`${uploads.length} screenshot tidak dipindahkan (tambahkan --upload-dir untuk ikut memindahkannya).`);
    } else {
      for (const u of uploads) {
        const target = join(o.uploadDir, String(u.owner), basename(String(u.path)));
        files.push([String(u.path), target]);
        tUploads.rows.push([u.id, u.owner, target, u.mime, Number(u.bytes), u.sha256, toDate(u.created_at), toDate(u.expires_at)]);
      }
    }
    const tAudit = {
      name: "audit_log",
      cols: ["id", "at", "actor_id", "actor_email", "action", "target_id", "target_email", "detail", "ip"],
      rows: has("audit_log") ? all("SELECT * FROM audit_log ORDER BY id").map((a) => [
        a.id,
        toDate(a.at),
        a.actor_id ?? null,
        str(a.actor_email, 254),
        str(a.action, 64),
        a.target_id ?? null,
        str(a.target_email, 254),
        json(a.detail, true),
        str(a.ip, 64)
      ]) : []
    };
    const tErrors = {
      name: "error_log",
      cols: ["id", "at", "source", "mission_id", "user_id", "message"],
      rows: has("error_log") ? all("SELECT * FROM error_log ORDER BY id").map((e) => [e.id, toDate(e.at), str(e.source, 32), e.mission_id ?? null, e.user_id ?? null, str(e.message, 500)]) : []
    };
    const tIps = {
      name: "ip_blocks",
      cols: ["ip", "reason", "created_at", "created_by"],
      rows: has("ip_blocks") ? all("SELECT * FROM ip_blocks").map((b) => [str(b.ip, 64), str(b.reason, 200), toDate(b.created_at) ?? now, str(b.created_by, 254)]) : []
    };
    return { tables: [tUsers, tMissions, tEvents, tEvidence, tReports, tUploads, tAudit, tErrors, tIps], files, notes };
  } finally {
    db.close();
  }
}
function insertStatements(t, batch = 200) {
  const out = [];
  for (let i = 0; i < t.rows.length; i += batch) {
    out.push(mysql.format(`INSERT INTO ${t.name} (${t.cols.join(", ")}) VALUES ?`, [t.rows.slice(i, i + batch)], false, "Z"));
  }
  return out;
}
function toSqlFile(c) {
  const lines = [
    "-- Ventra: data dari aplikasi lama (SQLite). Impor SETELAH aplikasi Node.js pernah berjalan sekali (tabel sudah dibuat).",
    "-- Database tujuan harus masih kosong.",
    "SET NAMES utf8mb4;",
    "SET time_zone = '+00:00';",
    "SET FOREIGN_KEY_CHECKS = 0;",
    "START TRANSACTION;"
  ];
  for (const t of c.tables) lines.push(...insertStatements(t).map((s) => s + ";"));
  lines.push("COMMIT;", "SET FOREIGN_KEY_CHECKS = 1;", "");
  return lines.join("\n");
}

// src/import-sqlite.ts
loadDotenv(".env");
loadDotenv("apps/api/.env");
function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] ?? null : null;
}
async function main() {
  const file = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && !(i > 0 && all[i - 1].startsWith("--")));
  if (!file) {
    console.log("Pakai: npm run import:sqlite -- PATH/ventra.db [--sql out.sql] [--db mysql://...] [--upload-dir DIR] [--copy-to DIR]");
    return 1;
  }
  const dbFile = resolve(file);
  const uploadDir = arg("--upload-dir");
  const c = convertSqlite(dbFile, { uploadDir });
  for (const t of c.tables) console.log(`${t.name.padEnd(10)} ${t.rows.length} baris`);
  for (const n of c.notes) console.log("Catatan: " + n);
  if (c.files.length) {
    const oldRoot = dirname(dirname(dbFile));
    const copyTo = arg("--copy-to");
    for (const [from, to] of c.files) {
      const src = isAbsolute(from) ? from : join2(oldRoot, from);
      if (copyTo) {
        const dest = join2(copyTo, relative(uploadDir, to));
        await mkdir(dirname(dest), { recursive: true });
        await copyFile(src, dest);
      } else {
        console.log(`  salin ${src}  \u2192  ${to}`);
      }
    }
    if (copyTo) console.log(`${c.files.length} screenshot disalin ke ${copyTo} (unggah isinya ke ${uploadDir} di server).`);
  }
  const out = arg("--sql");
  if (out) {
    await writeFile(out, toSqlFile(c));
    console.log(`Selesai: ${out}. Jalankan aplikasi sekali (tabel dibuat otomatis), lalu impor file ini lewat phpMyAdmin.`);
    return 0;
  }
  const url = arg("--db") || loadConfig().DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL kosong. Isi di .env, pakai --db mysql://..., atau buat file dengan --sql out.sql.");
    return 1;
  }
  const pool = createPool(url, 1);
  try {
    await migrate(pool);
    const [rows] = await pool.query("SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM missions) AS n");
    if (Number(rows[0]?.n) > 0) {
      console.error("Database tujuan sudah berisi data. Impor hanya untuk database baru yang masih kosong.");
      return 1;
    }
    const conn = await pool.getConnection();
    try {
      await conn.query("SET FOREIGN_KEY_CHECKS = 0");
      await conn.beginTransaction();
      for (const t of c.tables) for (const stmt of insertStatements(t)) await conn.query(stmt);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      await conn.query("SET FOREIGN_KEY_CHECKS = 1");
      conn.release();
    }
    console.log("Selesai: data lama sudah masuk ke database.");
    return 0;
  } finally {
    await pool.end();
  }
}
main().then(
  (code) => process.exit(code),
  (e) => {
    console.error("Gagal: " + (e.message ?? e));
    process.exit(1);
  }
);
//# sourceMappingURL=import-sqlite.js.map