import nodemailer, { type Transporter } from "nodemailer";
import type { Config } from "../config/env.js";
import { isProduction } from "../config/env.js";

/** Explanations for each failure kind (shown to admins; users get a short generic message). */
export const KIND_HELP: Record<string, string> = {
  not_configured:
    "Email belum diatur. Isi SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD dan MAIL_FROM di hPanel (Hostinger email: smtp.hostinger.com port 465).",
  auth: "Login ditolak. Untuk API Brevo: periksa BREVO_API_KEY (xkeysib-...). Untuk SMTP: Periksa SMTP_USER dan SMTP_PASSWORD (untuk Gmail: pakai 'Sandi aplikasi' 16 huruf).",
  connection: "Tidak bisa terhubung ke server email (hosting bisa memblokir port SMTP: pakai BREVO_API_KEY yang lewat https). Periksa SMTP_HOST/SMTP_PORT (Hostinger: smtp.hostinger.com port 465).",
  tls: "Gagal membuat koneksi aman (TLS). Pakai port 465 (SSL) atau 587 (STARTTLS).",
  recipient: "Alamat penerima ditolak oleh server email (alamat tidak ada atau tidak bisa menerima pesan).",
  sender: "Alamat pengirim (MAIL_FROM) ditolak. MAIL_FROM harus alamat yang boleh dipakai akun ini (Brevo: sender atau domain yang sudah terverifikasi).",
  smtp: "Server SMTP menolak pesan.",
};

export class MailError extends Error {
  constructor(
    readonly kind: string,
    readonly detail = "",
  ) {
    super(KIND_HELP[kind] ?? "Email gagal dikirim.");
  }
}

export type Button = [label: string, url: string];

export interface Mailer {
  readonly dev: boolean;
  readonly describe: string;
  send(to: string, subject: string, text: string, button?: Button | null): Promise<void>;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

/** HTML alternative of the plain text. `button` renders a call-to-action; the paragraph holding the raw link is left out. */
export function renderHtml(text: string, button?: Button | null): string {
  const paras = text
    .split("\n\n")
    .filter((p) => p.trim() && !(button && p.includes(button[1])))
    .map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const btn = button
    ? `<p style="margin:22px 0"><a href="${esc(button[1])}" style="display:inline-block;background:#7668F5;color:#ffffff;` +
      `text-decoration:none;font-weight:700;padding:13px 26px;border-radius:999px">${esc(button[0])}</a></p>` +
      `<p style="margin:0 0 14px;font-size:12px;color:#6b7280">Jika tombol tidak berfungsi, salin link ini ke browser:<br>` +
      `<span style="word-break:break-all">${esc(button[1])}</span></p>`
    : "";
  return (
    '<!doctype html><html><body style="margin:0;background:#f5f4ff;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#141833">' +
    '<div style="max-width:520px;margin:0 auto;padding:32px 20px"><div style="background:#ffffff;border-radius:20px;padding:28px;border:1px solid #e6e3ff">' +
    '<div style="font-weight:800;font-size:20px;color:#252B50;margin-bottom:18px">Ventra</div>' +
    `${paras}${btn}</div><p style="text-align:center;font-size:12px;color:#7668F5;margin-top:16px">From Complexity to Clarity.</p></div></body></html>`
  );
}

/** Development: nothing is sent; the message (with its link) goes to the server log and to `outbox` for tests. */
export class DevMailer implements Mailer {
  readonly dev = true;
  readonly describe = "Mode dev (email tidak dikirim; link tercetak di log server)";
  outbox: { to: string; subject: string; text: string }[] = [];

  constructor(private readonly print = true) {}

  async send(to: string, subject: string, text: string): Promise<void> {
    this.outbox.push({ to, subject, text });
    if (this.print) {
      const bar = "=".repeat(64);
      console.log(`\n${bar}\n[Ventra · mode dev] Email TIDAK benar-benar dikirim. Isinya:\nKepada : ${to}\nSubjek : ${subject}\n\n${text}\n${bar}\n`);
    }
  }
}

/** Production without SMTP settings: every send fails with a clear reason (dev mode would leak links into the log). */
export class DisabledMailer implements Mailer {
  readonly dev = false;
  readonly describe = "Email belum diatur (SMTP kosong)";
  async send(): Promise<void> {
    throw new MailError("not_configured");
  }
}

interface SmtpError {
  code?: string;
  command?: string;
  responseCode?: number;
  rejected?: string[];
}

export function classifySmtpError(e: unknown): MailError {
  const err = (e ?? {}) as SmtpError;
  const code = err.code ?? "";
  const cmd = (err.command ?? "").toUpperCase();
  if (code === "EAUTH" || cmd.startsWith("AUTH")) return new MailError("auth", String(err.responseCode ?? code));
  if (code === "EENVELOPE" || cmd.startsWith("RCPT")) {
    return cmd.startsWith("MAIL") ? new MailError("sender", String(err.responseCode ?? "")) : new MailError("recipient", "recipient refused");
  }
  if (cmd.startsWith("MAIL")) return new MailError("sender", String(err.responseCode ?? ""));
  if (code === "ETLS") return new MailError("tls", code);
  if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "ECONNREFUSED", "ENOTFOUND"].includes(code)) return new MailError("connection", code);
  return new MailError("smtp", code || "unknown");
}

export class SmtpMailer implements Mailer {
  readonly dev = false;
  readonly describe: string;
  private readonly from: string;
  private readonly transport: Transporter;

  constructor(host: string, port: number, user: string, password: string, sender: string, name = "Ventra") {
    const addr = (sender || user).trim();
    this.from = addr.includes("<") ? addr : `"${name}" <${addr}>`;
    this.describe = `SMTP ${host}:${port} sebagai ${user || "(tanpa login)"}`;
    this.transport = nodemailer.createTransport({
      host: host.trim(),
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: user ? { user: user.trim(), pass: password.replace(/ /g, "") } : undefined,
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 20_000,
    });
  }

  async send(to: string, subject: string, text: string, button?: Button | null): Promise<void> {
    let info: { rejected?: unknown[] };
    try {
      info = await this.transport.sendMail({ from: this.from, to, subject, text, html: renderHtml(text, button) });
    } catch (e) {
      throw classifySmtpError(e);
    }
    if (info.rejected && info.rejected.length) throw new MailError("recipient", "recipient refused");
  }
}

/** "Ventra <a@b.c>" or "a@b.c" -> { name, email }. */
export function parseSender(sender: string, fallbackName = "Ventra"): { name: string; email: string } {
  const m = sender.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1]!.trim() || fallbackName, email: m[2]!.trim() } : { name: fallbackName, email: sender.trim() };
}

/** Brevo transactional API over https (port 443): works where shared hosting blocks outgoing SMTP ports. */
export class BrevoApiMailer implements Mailer {
  readonly dev = false;
  readonly describe: string;
  private readonly sender: { name: string; email: string };

  constructor(
    private readonly apiKey: string,
    sender: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.sender = parseSender(sender);
    this.describe = `API Brevo (https) sebagai ${this.sender.email || "(MAIL_FROM kosong)"}`;
  }

  async send(to: string, subject: string, text: string, button?: Button | null): Promise<void> {
    if (!this.sender.email) throw new MailError("sender", "MAIL_FROM kosong");
    let r: Response;
    try {
      r = await this.fetcher("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": this.apiKey.trim(), "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: this.sender, to: [{ email: to }], subject, textContent: text, htmlContent: renderHtml(text, button) }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new MailError("connection", (e as Error).name || "fetch failed");
    }
    if (r.ok) return;
    const body = (await r.text().catch(() => "")).slice(0, 300);
    if (r.status === 401 || r.status === 403) throw new MailError("auth", `Brevo ${r.status}: ${body}`);
    if (/sender/i.test(body)) throw new MailError("sender", `Brevo ${r.status}: ${body}`);
    if (/email|recipient|to\b/i.test(body) && r.status === 400) throw new MailError("recipient", `Brevo ${r.status}: ${body}`);
    throw new MailError("smtp", `Brevo ${r.status}: ${body}`);
  }
}

export function buildMailer(c: Config, opts: { print?: boolean } = {}): Mailer {
  if (c.BREVO_API_KEY) return new BrevoApiMailer(c.BREVO_API_KEY, c.MAIL_FROM);
  // A login name without its password cannot work: treat it as not configured.
  const ready = !!c.SMTP_HOST && !(c.SMTP_USER && !c.SMTP_PASSWORD);
  if (ready) return new SmtpMailer(c.SMTP_HOST, c.SMTP_PORT, c.SMTP_USER, c.SMTP_PASSWORD, c.MAIL_FROM);
  return isProduction(c) ? new DisabledMailer() : new DevMailer(opts.print ?? true);
}
