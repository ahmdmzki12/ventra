import {
  PLAN_MONTHLY_MISSIONS,
  Repo,
  isPlan
} from "./chunk-GLPT5B3I.js";
import {
  createDb,
  createPool,
  loadConfig,
  loadDotenv,
  migrate
} from "./chunk-IPYKFRGQ.js";

// src/cli.ts
loadDotenv(".env");
loadDotenv("apps/api/.env");
var config = loadConfig();
var [cmd, emailArg, planArg] = process.argv.slice(2);
var usage = "Pakai: npm run cli -- set-admin EMAIL | remove-admin EMAIL | set-plan EMAIL free|pro|team";
async function main() {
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
//# sourceMappingURL=cli.js.map