import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

/** Reads .env (local only; on Hostinger the variables come from hPanel). Existing environment variables win. */
export function loadDotenv(path = ".env"): void {
  try {
    process.loadEnvFile(path);
  } catch {
    /* no .env file: fine in production */
  }
}

const bool = (d: boolean) =>
  z.string().optional().transform((v) => (v === undefined || v === "" ? d : !["0", "false", "no", "off"].includes(v.trim().toLowerCase())));
const int = (d: number) => z.coerce.number().int().nonnegative().default(d);
const list = z
  .string()
  .default("")
  .transform((v) => v.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));

const envSchema = z.object({
  // Unset = production (safe default: no dev mailer printing links, secure cookies). Local .env sets development.
  NODE_ENV: z.enum(["development", "production", "test"]).default("production"),
  HOST: z.string().default("127.0.0.1"),
  // A number, or (on some hosts) a socket path handed over by the platform
  PORT: z
    .string()
    .default("3000")
    .transform((v) => (/^\d+$/.test(v.trim()) ? Number(v) : v.trim())),
  PUBLIC_BASE_URL: z.url().default("http://localhost:3000"),

  DATABASE_URL: z.string().default(""),
  // Shared hosting limits connections per database user: keep the pool small
  DB_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(5),

  // Empty = ~/ventra-data/uploads in production (outside the app folder, which is replaced on every redeploy)
  UPLOAD_DIR: z.string().default(""),
  MAX_UPLOAD_MB: int(8),
  MAX_UPLOADS_PER_MISSION: int(5),
  UPLOAD_RETENTION_DAYS: int(30),

  LLM_PROVIDER: z.string().default("").transform((v) => v.toLowerCase()),
  GEMINI_API_KEY: z.string().default(""),
  ANTHROPIC_API_KEY: z.string().default(""),
  LLM_TEXT_MODEL: z.string().default(""),
  LLM_VISION_MODEL: z.string().default(""),
  LLM_FALLBACK_MODELS: z.string().default(""),
  SEARCH_PROVIDER: z.string().default("").transform((v) => v.toLowerCase()),
  TAVILY_API_KEY: z.string().default(""),
  BRAVE_SEARCH_API_KEY: z.string().default(""),
  PAGE_READER: z.string().default("tavily").transform((v) => v.toLowerCase()),
  URL_FETCH_TIMEOUT_S: int(10),
  MISSION_MAX_SEARCHES: int(25),
  MISSION_MAX_FETCHES: int(20),
  MISSION_MAX_VISION_CALLS: int(5),
  MISSION_MAX_LLM_CALLS: int(30),
  // Missions run inside the web process (shared hosting has no background workers): keep this small
  MISSION_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(2),
  SMART_MAX_PREMIUM_PCT: int(30),
  SMART_AGENT: bool(true),

  SMTP_HOST: z.string().default(""),
  SMTP_PORT: int(465),
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  MAIL_FROM: z.string().default(""),
  // Brevo HTTP API key (xkeysib-...): sends over https (port 443) instead of SMTP, for hosts that block outgoing SMTP
  BREVO_API_KEY: z.string().default(""),
  EMAIL_VERIFY_HOURS: int(24),
  PASSWORD_RESET_MINUTES: int(60),
  EMAIL_DNS_CHECK: bool(true),

  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  APPLE_CLIENT_ID: z.string().default(""),
  APPLE_CLIENT_SECRET: z.string().default(""),

  // Cloudflare Web Analytics token (dash.cloudflare.com -> Analytics & Logs -> Web Analytics); empty = no analytics
  CF_ANALYTICS_TOKEN: z.string().trim().default(""),

  SESSION_DAYS: z.coerce.number().int().min(1).default(30),
  GUEST_MISSIONS: int(1),
  GUEST_PER_IP_DAYS: int(30),
  REGISTER_PER_HOUR: int(8),
  // Accounts with these emails get the admin role (on shared hosting there may be no terminal to run the CLI)
  ADMIN_EMAILS: list,
  // How many proxies sit in front of the app. Hostinger: 1. Trusting "all" would let a client fake its IP with X-Forwarded-For.
  TRUST_PROXY: z
    .string()
    .default("1")
    .transform((v): number | false => {
      const t = v.trim().toLowerCase();
      if (["0", "false", "no", "off", ""].includes(t)) return false;
      if (t === "true") return 1;
      const n = Number(t);
      return Number.isInteger(n) && n > 0 ? n : 1;
    }),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): Config {
  // An empty value means "not set" (hPanel and .env.example often hold empty keys)
  const r = envSchema.safeParse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== "")));
  if (!r.success) {
    const lines = r.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Konfigurasi .env tidak valid:\n${lines}`);
  }
  return r.data;
}

export const isProduction = (c: Config) => c.NODE_ENV === "production";

export function uploadDir(c: Config): string {
  if (c.UPLOAD_DIR) return resolve(c.UPLOAD_DIR);
  return isProduction(c) ? join(homedir(), "ventra-data", "uploads") : resolve("data", "uploads");
}

export const maxUploadBytes = (c: Config) => c.MAX_UPLOAD_MB * 1024 * 1024;

export function llmConfigured(c: Config): boolean {
  if (!c.LLM_TEXT_MODEL) return false;
  return (c.LLM_PROVIDER === "gemini" && !!c.GEMINI_API_KEY) || (c.LLM_PROVIDER === "anthropic" && !!c.ANTHROPIC_API_KEY);
}

export function searchConfigured(c: Config): boolean {
  return (c.SEARCH_PROVIDER === "tavily" && !!c.TAVILY_API_KEY) || (c.SEARCH_PROVIDER === "brave" && !!c.BRAVE_SEARCH_API_KEY);
}

export function missingProviders(c: Config): string[] {
  const miss: string[] = [];
  if (!llmConfigured(c)) miss.push("llm (set LLM_PROVIDER=gemini, GEMINI_API_KEY and LLM_TEXT_MODEL)");
  if (!searchConfigured(c)) miss.push("search (set SEARCH_PROVIDER=tavily and TAVILY_API_KEY)");
  return miss;
}
