#!/usr/bin/env node
// Checks before and after deploying to Hostinger. Never prints secret values.
//
//   npm run deploy:check                              before deploy: code pushed, lockfile, build, env file complete
//   npm run deploy:check -- --url https://domain      after deploy: also checks the live site
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
const arg = (n) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] ?? null : null;
};
let bad = 0;
let warn = 0;
const ok = (m) => console.log("  ✓ " + m);
const fail = (m) => (bad++, console.log("  ✗ " + m));
const note = (m) => (warn++, console.log("  ! " + m));
const git = (...a) => execFileSync("git", a, { cwd: ROOT, encoding: "utf8" }).trim();

console.log("Kode");
const [major, minor] = process.versions.node.split(".").map(Number);
major > 22 || (major === 22 && minor >= 12) ? ok(`Node ${process.versions.node}`) : fail(`Node ${process.versions.node}: butuh 22.12 atau lebih baru`);
existsSync(join(ROOT, "package-lock.json")) ? ok("package-lock.json ada") : fail("package-lock.json tidak ada (jalankan npm install lalu commit)");
try {
  git("fetch", "-q", "origin");
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  if (git("status", "--porcelain")) note("Ada perubahan yang belum di-commit (tidak ikut ter-deploy)");
  const B = "master"; // branch yang di-deploy Hostinger
  const ahead = git("rev-list", "--count", `origin/${B}..${B}`);
  const behind = git("rev-list", "--count", `${B}..origin/${B}`);
  ahead === "0" && behind === "0" ? ok(`${B} sama dengan GitHub (origin/${B})`) : fail(`${B} belum sinkron dengan GitHub: ${ahead} commit belum di-push, ${behind} belum di-pull`);
  if (branch !== B) note(`Branch aktif: ${branch} (Hostinger men-deploy ${B})`);
} catch (e) {
  note("Tidak bisa memeriksa git: " + e.message.split("\n")[0]);
}
if (!process.argv.includes("--no-build")) {
  try {
    execFileSync("npm", ["run", "build"], { cwd: ROOT, stdio: "pipe" });
    ok("npm run build berhasil (sama dengan build command di Hostinger)");
  } catch (e) {
    fail("npm run build gagal:\n" + String(e.stdout ?? "").slice(-1500) + String(e.stderr ?? "").slice(-1500));
  }
}
existsSync(join(ROOT, "apps/api/dist/server.js")) ? ok("entry file apps/api/dist/server.js ada") : fail("apps/api/dist/server.js tidak ada");

console.log("\nEnvironment variables (.deploy/hostinger.env)");
const envFile = arg("--env") ?? join(ROOT, ".deploy/hostinger.env");
if (!existsSync(envFile)) {
  note("Belum ada. Buat dengan: npm run deploy:prep -- --domain https://domain-anda");
} else {
  const env = parseEnv(readFileSync(envFile, "utf8"));
  const need = {
    PUBLIC_BASE_URL: "alamat situs",
    GEMINI_API_KEY: "key Gemini",
    LLM_TEXT_MODEL: "model Gemini",
    TAVILY_API_KEY: "key Tavily",
    MAIL_FROM: "alamat pengirim",
    GOOGLE_CLIENT_ID: "Google Login",
    GOOGLE_CLIENT_SECRET: "Google Login",
    ADMIN_EMAILS: "akun admin",
  };
  for (const [k, what] of Object.entries(need)) env[k] ? ok(`${k} terisi`) : fail(`${k} kosong (${what})`);
  if (env.BREVO_API_KEY) ok("BREVO_API_KEY terisi (email lewat API Brevo, https)");
  else for (const k of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"]) env[k] ? ok(`${k} terisi`) : fail(`${k} kosong (atau isi BREVO_API_KEY)`);
  const base = env.PUBLIC_BASE_URL ?? "";
  if (base.includes("GANTI-DENGAN")) fail("PUBLIC_BASE_URL masih contoh; isi domain Anda");
  else if (base && !base.startsWith("https://")) fail("PUBLIC_BASE_URL harus https:// (cookie login aman hanya lewat https)");
  if (/localhost|127\.0\.0\.1/.test(base)) fail("PUBLIC_BASE_URL masih alamat lokal");
  for (const k of ["PORT", "HOST", "NODE_ENV"]) if (env[k]) fail(`${k} jangan diisi di Hostinger`);
  if (env.DATABASE_URL && /127\.0\.0\.1:3307|ventra_dev|ventra_test/.test(env.DATABASE_URL)) fail("DATABASE_URL masih database lokal (Docker)");
  if (!env.DATABASE_URL) note("DATABASE_URL kosong di file: isi lewat wizard 'Connect a database' di hPanel");
  if (env.SMTP_PORT && !env.BREVO_API_KEY && !["465", "587", "2525"].includes(env.SMTP_PORT)) note(`SMTP_PORT ${env.SMTP_PORT}: biasanya 465 (SSL) atau 587`);
  if (env.EMAIL_DNS_CHECK === "0") note("EMAIL_DNS_CHECK=0: sebaiknya 1 di produksi");
}

const url = arg("--url");
if (url) {
  const base = url.replace(/\/+$/, "");
  console.log(`\nSitus ${base}`);
  try {
    const r = await fetch(base + "/health", { signal: AbortSignal.timeout(20_000) });
    const h = await r.json().catch(() => null);
    if (!h) fail(`/health tidak menjawab JSON (HTTP ${r.status}); cek log build/aplikasi di hPanel`);
    else {
      h.status === "ok" ? ok(`/health ok (versi ${h.version})`) : fail(`/health status ${h.status}`);
      h.database === "ready" ? ok("database ready") : fail(`database: ${h.database} (lihat tabel /health di docs/DEPLOY-HOSTINGER.md)`);
      (h.providers_missing ?? []).length ? fail("layanan belum lengkap: " + h.providers_missing.join("; ")) : ok("Gemini dan Tavily terpasang");
    }
    const home = await fetch(base + "/", { signal: AbortSignal.timeout(20_000) });
    const html = await home.text();
    home.ok && html.includes('type="module"') ? ok("halaman utama (React) terbuka") : fail(`halaman utama HTTP ${home.status}`);
    const sp = await fetch(base + "/admin", { signal: AbortSignal.timeout(20_000) });
    sp.ok ? ok("rute halaman (/admin) dilayani") : fail(`/admin HTTP ${sp.status}`);
    const g = await fetch(base + "/api/v1/auth/providers", { signal: AbortSignal.timeout(20_000) }).then((x) => x.json()).catch(() => null);
    if (g) g.google ? ok("Login Google aktif") : note("Login Google belum aktif (GOOGLE_CLIENT_ID/SECRET)");
    if (!base.startsWith("https://")) fail("situs belum https");
    console.log(`  · Pastikan redirect URI Google: ${base}/api/v1/auth/oauth/google/callback`);
  } catch (e) {
    fail("situs tidak bisa dihubungi: " + e.message);
  }
}

console.log(`\n${bad ? `${bad} masalah` : "Tidak ada masalah"}${warn ? `, ${warn} catatan` : ""}.`);
process.exit(bad ? 1 : 0);
