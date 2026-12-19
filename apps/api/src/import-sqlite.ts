// Moves the old Python app's data (SQLite) into MySQL. Two ways:
//
//   1) A .sql file to import in phpMyAdmin (hPanel → Databases → phpMyAdmin → Import), no remote access needed:
//        npm run import:sqlite -- ../backend/data/ventra.db --sql ventra-data.sql
//   2) Straight into a database (DATABASE_URL from .env, or --db mysql://...):
//        npm run import:sqlite -- ../backend/data/ventra.db
//
// Options: --upload-dir DIR  also move screenshots; DIR = UPLOAD_DIR on the new server (files are copied to --copy-to
//                            when given, otherwise listed so you can upload them yourself)
//          --copy-to DIR     local folder that becomes DIR (e.g. a folder you upload with the File Manager)
// The target database must be empty (fresh install): nothing is overwritten.
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { loadConfig, loadDotenv } from "./config/env.js";
import { createPool, migrate } from "./db/client.js";
import { convertSqlite, insertStatements, toSqlFile } from "./db/import-sqlite.js";

loadDotenv(".env");
loadDotenv("apps/api/.env");

function arg(name: string): string | null {
  const i = process.argv.indexOf(name);
  return i > 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main(): Promise<number> {
  const file = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && !(i > 0 && all[i - 1]!.startsWith("--")));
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
    const oldRoot = dirname(dirname(dbFile)); // old paths are relative to the backend folder (backend/data/uploads/...)
    const copyTo = arg("--copy-to");
    for (const [from, to] of c.files) {
      const src = isAbsolute(from) ? from : join(oldRoot, from);
      if (copyTo) {
        const dest = join(copyTo, relative(uploadDir!, to));
        await mkdir(dirname(dest), { recursive: true });
        await copyFile(src, dest);
      } else {
        console.log(`  salin ${src}  →  ${to}`);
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
    if (Number((rows as { n: number }[])[0]?.n) > 0) {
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
    console.error("Gagal: " + ((e as Error).message ?? e));
    process.exit(1);
  },
);
