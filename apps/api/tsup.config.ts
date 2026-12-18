import { defineConfig } from "tsup";

// Two files for production (server.js and cli.js): workspace packages (@ventra/*) are bundled in, npm dependencies stay external
// (installed by `npm ci` on Hostinger). Start with: node apps/api/dist/server.js
export default defineConfig({
  entry: ["src/server.ts", "src/cli.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  noExternal: [/^@ventra\//],
});
