import { buildApp } from "./app.js";
import { isProduction, loadConfig, loadDotenv } from "./config/env.js";
import { buildServices, onDatabaseReady, runMaintenance } from "./services.js";

async function main(): Promise<void> {
  loadDotenv(".env");
  loadDotenv("apps/api/.env");
  const config = loadConfig();
  const services = buildServices({ config });
  const app = await buildApp({ config, services, logger: true });
  const log = (m: string) => app.log.info(m);
  services.log = log;

  if (!config.DATABASE_URL) app.log.error("DATABASE_URL kosong: aplikasi jalan tanpa database. Isi DATABASE_URL di hPanel lalu restart.");
  if (isProduction(config) && /localhost|127\.0\.0\.1/.test(config.PUBLIC_BASE_URL)) {
    app.log.error("PUBLIC_BASE_URL masih alamat lokal: link di email dan login Google akan salah. Isi https://domain-anda di hPanel.");
  }
  if (isProduction(config) && services.mailer.describe.startsWith("Email belum")) {
    app.log.error("SMTP belum diatur: email verifikasi dan reset sandi tidak akan terkirim. Isi SMTP_* di hPanel.");
  }

  // The database is prepared in the background (migrations, then admin roles and cleanup); retried every 30 s on failure.
  services.dbState.onReady = async () => {
    await onDatabaseReady(services);
    log("database siap");
  };
  void services.dbState.start();

  // Housekeeping every 6 hours (a timer that dies with the process is fine: it runs again at the next start)
  setInterval(() => {
    if (services.dbState.status === "ready") runMaintenance(services).catch((e) => app.log.error(e, "maintenance gagal"));
  }, 6 * 3_600_000).unref();

  // Hostinger gives the port (or a socket path) in PORT and puts its own proxy in front: listen on every interface there.
  const listen =
    typeof config.PORT === "string"
      ? { path: config.PORT }
      : { host: process.env.PORT && isProduction(config) ? "0.0.0.0" : config.HOST, port: config.PORT };
  try {
    await app.listen(listen);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }

  for (const sig of ["SIGTERM", "SIGINT"] as const) {
    process.on(sig, () => {
      void services.queue
        .stop()
        .then(() => app.close())
        .then(() => services.dbState.close())
        .then(() => process.exit(0));
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
