import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Development: Vite serves the React app on :5173 and forwards API calls to the Fastify server on :3000.
// Production: `vite build` writes dist/, which the Fastify server serves itself (one Node app on Hostinger).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:3000",
      "/health": "http://127.0.0.1:3000",
    },
  },
  build: { outDir: "dist", sourcemap: false },
});
