import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";

// Same format and parameters as the Python version, so accounts move over without a password reset:
// scrypt$<salt hex>$<hash hex>, N=16384, r=8, p=1, 32 bytes.
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

function scryptAsync(pw: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(pw, salt, KEYLEN, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scryptAsync(pw, salt);
  return `scrypt$${salt.toString("hex")}$${h.toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  try {
    const [kind, salt, h] = stored.split("$");
    if (kind !== "scrypt" || !salt || !h) return false;
    const calc = await scryptAsync(pw, Buffer.from(salt, "hex"));
    const want = Buffer.from(h, "hex");
    return want.length === calc.length && timingSafeEqual(calc, want);
  } catch {
    return false;
  }
}

/** 32 random bytes, URL-safe (like Python's secrets.token_urlsafe(32)). */
export const newToken = () => randomBytes(32).toString("base64url");

/** Only this hash is stored, never the token itself. */
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export const sha256Hex = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** usr_ + 12 hex characters (same shape as the Python ids). */
export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
