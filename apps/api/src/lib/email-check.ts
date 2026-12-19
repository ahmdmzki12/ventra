import { lookup } from "node:dns/promises";
import { Resolver } from "node:dns/promises";

// Registration email checks: syntax, common typos, throwaway inboxes, and "can this domain receive mail?" (MX, else A/AAAA).
// If DNS cannot be reached the address is allowed: the verification link still proves it works.

const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com",
  "sharklasers.com", "getnada.com", "dispostable.com", "maildrop.cc", "fakeinbox.com", "throwawaymail.com", "mohmal.com",
]);
const TYPO: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.co": "gmail.com", "gmal.com": "gmail.com", "gamil.com": "gmail.com",
  "gnail.com": "gmail.com", "gmail.con": "gmail.com", "yahoo.co": "yahoo.com", "yaho.com": "yahoo.com", "hotmal.com": "hotmail.com",
  "outlok.com": "outlook.com", "icloud.co": "icloud.com",
};

export class EmailRejected extends Error {
  constructor(
    message: string,
    readonly code = "INVALID_EMAIL",
  ) {
    super(message);
  }
}

export function checkSyntax(email: string): string {
  const e = (email ?? "").trim().toLowerCase();
  if (e.length > 254 || e.split("@").length !== 2) throw new EmailRejected("Format email tidak valid.");
  const [local = "", domain = ""] = e.split("@");
  if (!local || local.length > 64 || !LOCAL.test(local)) throw new EmailRejected("Format email tidak valid.");
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((x) => LABEL.test(x)) || !/^[a-z]{2,63}$/.test(labels[labels.length - 1] ?? "")) {
    throw new EmailRejected("Domain email tidak valid.");
  }
  if (TYPO[domain]) throw new EmailRejected(`Mungkin maksud Anda @${TYPO[domain]}?`, "EMAIL_TYPO");
  if (DISPOSABLE.has(domain) || [".invalid", ".test", ".example", ".localhost"].some((s) => domain.endsWith(s))) {
    throw new EmailRejected("Gunakan alamat email pribadi atau kantor, bukan email sementara.", "EMAIL_DISPOSABLE");
  }
  return e;
}

export type MxStatus = "ok" | "nxdomain" | "nomx" | "nullmx" | "error";

export async function queryMx(domain: string, timeoutMs = 2000): Promise<MxStatus> {
  const r = new Resolver({ timeout: timeoutMs, tries: 1 });
  try {
    const recs = await r.resolveMx(domain);
    if (recs.some((x) => x.exchange === "" || x.exchange === ".")) return "nullmx"; // RFC 7505: does not accept mail
    return recs.length ? "ok" : "nomx";
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "ENOTFOUND") return "nxdomain";
    if (code === "ENODATA") return "nomx";
    return "error";
  }
}

const UNDELIVERABLE = "Domain email ini tidak bisa menerima email. Periksa lagi alamatnya.";

export async function checkDeliverable(email: string, mx: (d: string) => Promise<MxStatus> = queryMx): Promise<void> {
  const domain = email.split("@")[1] ?? "";
  const status = await mx(domain);
  if (status === "nxdomain" || status === "nullmx") throw new EmailRejected(UNDELIVERABLE, "EMAIL_UNDELIVERABLE");
  if (status === "nomx") {
    // no MX: mail falls back to the A/AAAA record
    try {
      await lookup(domain);
    } catch {
      throw new EmailRejected(UNDELIVERABLE, "EMAIL_UNDELIVERABLE");
    }
  }
}

export async function validateEmail(email: string, dns = true): Promise<string> {
  const e = checkSyntax(email);
  if (dns) await checkDeliverable(e);
  return e;
}

/** Loose check for places that only need "looks like an email" (forgot password, admin test email). */
export const EMAIL = /^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$/;
