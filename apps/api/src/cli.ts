// Admin tasks from a terminal (Hostinger: hPanel → SSH, then `cd` into the app folder):
//   npm run cli -- set-admin EMAIL      give an account access to the admin page
//   npm run cli -- remove-admin EMAIL   take that access away
//   npm run cli -- set-plan EMAIL free|pro|team
// Without a terminal, use ADMIN_EMAILS in hPanel instead.
import { isPlan, PLAN_MONTHLY_MISSIONS } from "@ventra/shared";
import { loadConfig, loadDotenv } from "./config/env.js";
import { createDb, createPool, migrate } from "./db/client.js";
import { Repo } from "./db/repo.js";

loadDotenv(".env");
loadDotenv("apps/api/.env");
const config = loadConfig();
const [cmd, emailArg, planArg] = process.argv.slice(2);
const usage = "Pakai: npm run cli -- set-admin EMAIL | remove-admin EMAIL | set-plan EMAIL free|pro|team";

async function main(): Promise<number> {
  if (!cmd || !emailArg) {
    console.log(usage);
    return 1;
  }
  if (!config.DATABASE_URL) {
    console.error("DATABASE_URL kosong.");
    return 1;
  }
  const pool = createPool(config.DATABASE_URL, 1);
  try {
    await migrate(pool);
    const repo = new Repo(createDb(pool));
    const email = emailArg.trim().toLowerCase();
    const u = await repo.getUserByEmail(email);
    if (!u || u.isGuest) {
      console.error("user tidak ditemukan (daftar dulu lewat aplikasi)");
      return 1;
    }
    if (cmd === "set-admin" || cmd === "remove-admin") {
      const role = cmd === "set-admin" ? "admin" : "user";
      await repo.setRole(email, role);
      await repo.audit(role === "admin" ? "admin.role_granted" : "admin.role_revoked", { email: "terminal" }, u, null, null);
      console.log(`${email} sekarang ${role === "admin" ? "ADMIN" : "user biasa"}`);
      if (config.ADMIN_EMAILS.length) console.log("Catatan: ADMIN_EMAILS terisi; saat server restart, daftar itu yang berlaku.");
      return 0;
    }
    if (cmd === "set-plan") {
      if (!planArg || !isPlan(planArg)) {
        console.error(`paket harus salah satu: ${Object.keys(PLAN_MONTHLY_MISSIONS).join(", ")}`);
        return 1;
      }
      await repo.setPlan(email, planArg);
      await repo.audit("admin.plan_changed", { email: "terminal" }, u, { old: u.plan, new: planArg }, null);
      console.log(`${email}: paket ${planArg}`);
      return 0;
    }
    console.log(usage);
    return 1;
  } finally {
    await pool.end();
  }
}

process.exit(await main());
