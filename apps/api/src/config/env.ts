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

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: int(3000),
  PUBLIC_BASE_URL: z.url().default("http://localhost:3000"),
  DATABASE_URL: z.string().default(""),
  UPLOAD_DIR: z.string().default("./data/uploads"),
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
  SMART_MAX_PREMIUM_PCT: int(30),
  SMART_AGENT: bool(true),
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: int(587),
  SMTP_USER: z.string().default(""),
  SMTP_PASSWORD: z.string().default(""),
  MAIL_FROM: z.string().default(""),
  EMAIL_VERIFY_HOURS: int(24),
  PASSWORD_RESET_MINUTES: int(60),
  EMAIL_DNS_CHECK: bool(true),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GUEST_MISSIONS: int(1),
  GUEST_PER_IP_DAYS: int(30),
  REGISTER_PER_HOUR: int(8),
  TRUST_PROXY: bool(true),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = envSchema.safeParse(env);
  if (!r.success) {
    const lines = r.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Konfigurasi .env tidak valid:\n${lines}`);
  }
  return r.data;
}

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
