#!/usr/bin/env node
// Prepares what you paste into hPanel, in the folder .deploy/ (never committed):
//   .deploy/hostinger.env   environment variables for production, built from your local .env
//   .deploy/ventra-data.sql data of the old Python app (only with --data PATH/ventra.db)
//
//   npm run deploy:prep -- --domain https://ventra.example.id [--data ../backend/data/ventra.db] [--admin you@mail.com]
//
// Values are written to the file only; the screen shows which keys are filled, never their values.
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, ".deploy");
const arg = (n) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] ?? null : null;
};

const local = existsSync(join(ROOT, ".env")) ? parseEnv(readFileSync(join(ROOT, ".env"), "utf8")) : {};
const example = readFileSync(join(ROOT, ".env.example"), "utf8");
const keys = [...example.matchAll(/^([A-Z0-9_]+)=/gm)].map((m) => m[1]);

let domain = (arg("--domain") || "").trim().replace(/\/+$/, "");
if (domain && !/^https?:\/\//.test(domain)) domain = "https://" + domain;
if (domain && !domain.startsWith("https://")) console.warn("! Domain sebaiknya memakai https://");

// Never on Hostinger: the platform sets these (an empty NODE_ENV means production)
const OMIT = new Set(["NODE_ENV", "HOST", "PORT"]);
// Production values that differ from a local development .env
const FORCE = {
  PUBLIC_BASE_URL: domain || "https://GANTI-DENGAN-DOMAIN-ANDA",
  DATABASE_URL: "", // from hPanel (Connect a database), never the local Docker database
  UPLOAD_DIR: "",
  EMAIL_DNS_CHECK: "1",
  TRUST_PROXY: "1",
  DB_POOL_SIZE: "5",
};
if (arg("--admin")) FORCE.ADMIN_EMAILS = arg("--admin").trim().toLowerCase();

const defaults = parseEnv(example);
const lines = [
  "# Ventra: environment variables untuk Hostinger (hPanel → aplikasi Node.js → Environment variables).",
  "# RAHASIA: jangan di-commit, jangan dikirim lewat chat. Hapus file ini setelah semua nilai dipindah ke hPanel.",
  "# Baris yang kosong = isi di hPanel (DATABASE_URL dari wizard 'Connect a database').",
  "",
];
const report = [];
for (const k of keys) {
  if (OMIT.has(k)) continue;
  const v = k in FORCE ? FORCE[k] : (local[k] ?? defaults[k] ?? "");
  lines.push(`${k}=${v}`);
  report.push([k, v]);
}

mkdirSync(OUT, { recursive: true, mode: 0o700 });
writeFileSync(join(OUT, "hostinger.env"), lines.join("\n") + "\n", { mode: 0o600 });
writeFileSync(join(OUT, ".gitignore"), "*\n");

const SECRET = /KEY|SECRET|SMTP_PASSWORD|DATABASE_URL/;
const MUST = ["PUBLIC_BASE_URL", "GEMINI_API_KEY", "LLM_TEXT_MODEL", "TAVILY_API_KEY", "SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "ADMIN_EMAILS"];
console.log("Dibuat: .deploy/hostinger.env\n");
for (const [k, v] of report) {
  if (!v && !MUST.includes(k) && k !== "DATABASE_URL") continue;
  const shown = !v ? "KOSONG" : SECRET.test(k) || k.startsWith("SMTP_USER") ? "terisi" : v;
  const flag = !v && (MUST.includes(k) || k === "DATABASE_URL") ? "  ← isi di hPanel" : "";
  console.log(`  ${k.padEnd(24)} ${shown}${flag}`);
}
if (!domain) console.log("\n! --domain belum diberikan: ganti PUBLIC_BASE_URL di file itu dengan domain Anda.");

const data = arg("--data");
if (data) {
  console.log("\nMenyiapkan data lama…");
  if (!existsSync(join(ROOT, "apps/api/dist/import-sqlite.js"))) execFileSync("npm", ["run", "build"], { cwd: ROOT, stdio: "inherit" });
  execFileSync(
    process.execPath,
    ["--no-warnings=ExperimentalWarning", join(ROOT, "apps/api/dist/import-sqlite.js"), resolve(data), "--sql", join(OUT, "ventra-data.sql")],
    { cwd: ROOT, stdio: "inherit" },
  );
  chmodSync(join(OUT, "ventra-data.sql"), 0o600); // user data
}
console.log("\nLangkah berikutnya: docs/DEPLOY-HOSTINGER.md. Periksa kesiapan: npm run deploy:check");
