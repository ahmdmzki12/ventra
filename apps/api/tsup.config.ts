import { defineConfig } from "tsup";

// One file for production: workspace packages (@ventra/*) are bundled in, npm dependencies stay external
// (installed by `npm ci` on Hostinger). Start with: node apps/api/dist/server.js
export default defineConfig({
  entry: ["src/server.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  noExternal: [/^@ventra\//],
});
