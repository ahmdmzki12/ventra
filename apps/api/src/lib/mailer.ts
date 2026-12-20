import { curLang, tx } from "./i18n.js";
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

export interface HtmlOpts {
  /** Big title at the top of the card (the subject). */
  heading?: string;
  /** Site address (PUBLIC_BASE_URL): logo image and footer link. */
  baseUrl?: string;
}

/**
 * Branded HTML version of the plain text: header with logo, title, paragraphs, a call-to-action button, a fallback link
 * and a footer. Tables + inline styles so it renders the same in Gmail, Outlook and phone mail apps.
 * `button` renders the call-to-action; the paragraph holding the raw link and the "— Ventra" signature are left out.
 */
export function renderHtml(text: string, button?: Button | null, opts: HtmlOpts = {}): string {
  const base = (opts.baseUrl ?? "").replace(/\/+$/, "");
  const all = text.split("\n\n").map((p) => p.trim()).filter((p) => p && !p.startsWith("—"));
  const isLink = (p: string) => !!button && p.includes(button[1]);
  const paras = all.filter((p) => !isLink(p));
  const preheader = esc((paras.find((p) => !/^halo\b/i.test(p)) ?? "").slice(0, 140));
  const cta = button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px"><tr>` +
      `<td align="center" bgcolor="#7668F5" style="border-radius:999px;background:#7668F5;background-image:linear-gradient(100deg,#7668F5,#5a4bd8)">` +
      `<a href="${esc(button[1])}" target="_blank" style="display:inline-block;padding:14px 30px;font-size:15px;font-weight:700;` +
      `color:#ffffff;text-decoration:none;border-radius:999px">${esc(button[0])} &rarr;</a></td></tr></table>` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr>` +
      `<td style="background:#f5f4ff;border:1px solid #e6e3ff;border-radius:12px;padding:12px 14px;font-size:12px;line-height:1.5;color:#6b7190">` +
      tx("Jika tombol di atas tidak berfungsi, salin dan tempel tautan berikut ke browser Anda:", "If the button above does not work, copy and paste this link into your browser:") + "<br>" +
      `<a href="${esc(button[1])}" style="color:#5a4bd8;word-break:break-all;text-decoration:underline">${esc(button[1])}</a></td></tr></table>`
    : "";
  let placed = false;
  const body = all
    .map((p, i) => {
      if (isLink(p)) {
        if (placed) return "";
        placed = true;
        return cta; // the button takes the place of the raw link
      }
      const last = i === all.length - 1 && paras.length > 2;
      const style = last
        ? "margin:0 0 16px;font-size:13px;line-height:1.6;color:#6b7190"
        : "margin:0 0 16px;font-size:15px;line-height:1.65;color:#2b3152";
      return `<p style="${style}">${esc(p).replace(/\n/g, "<br>")}</p>`;
    })
    .join("") + (placed ? "" : cta);
  const site = base ? base.replace(/^https?:\/\//, "") : "";
  const heading = opts.heading
    ? `<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;font-weight:800;color:#141833">${esc(opts.heading.replace(/\s+[-–·|]\s+Ventra$/, ""))}</h1>`
    : "";
  return (
    `<!doctype html><html lang="${curLang()}"><head>` + '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>Ventra</title></head>' +
    '<body style="margin:0;padding:0;background:#eeecfb;-webkit-text-size-adjust:100%">' +
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${preheader}</div>` +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eeecfb">' +
    '<tr><td align="center" style="padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">' +
    // header: brand banner (dark band with the wordmark when images are off or no site address)
    (base
      ? `<tr><td style="background:#07060f;border-radius:20px 20px 0 0;line-height:0;font-size:0">` +
        `<img src="${esc(base)}/email-header.jpg" width="560" alt="Ventra" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:20px 20px 0 0;color:#ffffff;font-size:20px;font-weight:800"></td></tr>`
      : '<tr><td style="background:#07060f;border-radius:20px 20px 0 0;padding:26px 28px;font-size:22px;font-weight:800;color:#ffffff">Ventra</td></tr>') +
    // card
    `<tr><td style="background:#ffffff;padding:30px 28px 10px;border-left:1px solid #e6e3ff;border-right:1px solid #e6e3ff">${heading}${body}</td></tr>` +
    // footer inside card
    '<tr><td style="background:#ffffff;border:1px solid #e6e3ff;border-top:0;border-radius:0 0 20px 20px;padding:0 28px 24px">' +
    '<div style="border-top:1px solid #eeecfb;padding-top:16px;font-size:14px;line-height:1.5;color:#2b3152">' +
    tx("Hormat kami,", "Kind regards,") +
    '<br><strong style="color:#7668F5">' +
    tx("Tim Ventra", "The Ventra Team") +
    "</strong></div></td></tr>" +
    // outer footer
    '<tr><td align="center" style="padding:22px 16px 0;font-size:12px;line-height:1.7;color:#8a8fb0">' +
    tx("Demi keamanan, Ventra tidak pernah meminta kata sandi atau kode rahasia Anda melalui email.", "For your security, Ventra never asks for your password or secret codes by email.") +
    "<br>" +
    tx("Email ini dikirim secara otomatis, mohon tidak membalas email ini.", "This email was sent automatically; please do not reply to it.") +
    (site ? `<br>${tx("Butuh bantuan? Kunjungi", "Need help? Visit")} <a href="${esc(base)}" style="color:#7668F5;text-decoration:none;font-weight:700">${esc(site)}</a>` : "") +
    `<br><br><span style="color:#a3a7c4">&copy; ${new Date().getFullYear()} Ventra &middot; From Complexity to Clarity.</span></td></tr>` +
    "</table></td></tr></table></body></html>"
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

  constructor(host: string, port: number, user: string, password: string, sender: string, name = "Ventra", private readonly baseUrl = "") {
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
      info = await this.transport.sendMail({ from: this.from, to, subject, text, html: renderHtml(text, button, { heading: subject, baseUrl: this.baseUrl }) });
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
    private readonly baseUrl = "",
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
        body: JSON.stringify({ sender: this.sender, to: [{ email: to }], subject, textContent: text, htmlContent: renderHtml(text, button, { heading: subject, baseUrl: this.baseUrl }) }),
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
  if (c.BREVO_API_KEY) return new BrevoApiMailer(c.BREVO_API_KEY, c.MAIL_FROM, fetch, c.PUBLIC_BASE_URL);
  // A login name without its password cannot work: treat it as not configured.
  const ready = !!c.SMTP_HOST && !(c.SMTP_USER && !c.SMTP_PASSWORD);
  if (ready) return new SmtpMailer(c.SMTP_HOST, c.SMTP_PORT, c.SMTP_USER, c.SMTP_PASSWORD, c.MAIL_FROM, "Ventra", c.PUBLIC_BASE_URL);
  return isProduction(c) ? new DisabledMailer() : new DevMailer(opts.print ?? true);
}
