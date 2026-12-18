import { buildApp } from "./app.js";
import { loadConfig, loadDotenv } from "./config/env.js";

loadDotenv(".env");
loadDotenv("apps/api/.env");
const config = loadConfig();
const app = await buildApp({ config, logger: true });

// Hostinger passes the port in PORT; listen on all interfaces there (it sits behind its own proxy)
const host = process.env.PORT && config.NODE_ENV === "production" ? "0.0.0.0" : config.HOST;
try {
  await app.listen({ host, port: config.PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, () => {
    void app.close().then(() => process.exit(0));
  });
}
