import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Development: Vite serves the React app on :5173 and forwards API calls to the Fastify server (PORT in the root .env).
// Production: `vite build` writes dist/, which the Fastify server serves itself (one Node app on Hostinger).
export default defineConfig(({ mode }) => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  const port = loadEnv(mode, root, "").PORT || "8000";
  const api = `http://127.0.0.1:${port}`;
  return {
    plugins: [react()],
    server: { port: 5173, proxy: { "/api": api, "/health": api } },
    build: { outDir: "dist", sourcemap: false },
  };
});
