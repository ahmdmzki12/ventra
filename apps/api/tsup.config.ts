import { defineConfig } from "tsup";

// Files for production (server.js, cli.js, import-sqlite.js): workspace packages (@ventra/*) are bundled in, npm dependencies stay external
// (installed by `npm ci` on Hostinger). Start with: node apps/api/dist/server.js
export default defineConfig({
  entry: ["src/server.ts", "src/cli.ts", "src/import-sqlite.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  noExternal: [/^@ventra\//],
  // keep "node:" in imports: node:sqlite (import-sqlite.js) only exists under that name
  removeNodeProtocol: false,
  // build stamp shown in /health (version "0.2.1+YYYYMMDDHHMM")
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")) },
});
