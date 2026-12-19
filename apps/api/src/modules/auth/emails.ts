import type { User } from "../../db/schema.js";
import { hashToken, newToken } from "../../lib/crypto.js";
import { KIND_HELP, MailError, type Button } from "../../lib/mailer.js";
import type { Services } from "../../services.js";

const SIGNATURE = "— Ventra · From Complexity to Clarity.";

/** Links in emails always use PUBLIC_BASE_URL, never the request's Host header (a forged Host could send reset links elsewhere). */
export const linkBase = (s: Services) => s.config.PUBLIC_BASE_URL.replace(/\/+$/, "");

const hello = (u: User) => (u.name ? `Halo ${u.name},` : "Halo,");

/** Sends; on failure writes the error log (with the admin-facing explanation) and re-throws MailError. */
export async function mailOrLog(s: Services, u: User, purpose: string, subject: string, text: string, button: Button | null) {
  try {
    await s.mailer.send(u.email, subject, text, button);
  } catch (e) {
    const err = e instanceof MailError ? e : new MailError("smtp", String(e));
    await s.audit("email.failed", null, null, u, { kind: purpose, reason: err.kind });
    await s.repo.logError("email", `${purpose}: ${KIND_HELP[err.kind] ?? err.kind}`, null, u.id);
    throw err;
  }
}

export async function sendVerification(s: Services, u: User): Promise<void> {
  const tok = newToken();
  await s.repo.setVerifyToken(u.id, hashToken(tok), s.config.EMAIL_VERIFY_HOURS);
  const link = `${linkBase(s)}/verify/${tok}`;
  const text =
    `${hello(u)}\n\nTerima kasih sudah mendaftar di Ventra. Klik tombol atau link di bawah ini untuk memverifikasi email Anda ` +
    `dan mengaktifkan akun:\n\n${link}\n\nLink ini berlaku ${s.config.EMAIL_VERIFY_HOURS} jam. Jika Anda tidak merasa mendaftar, abaikan email ini.\n\n${SIGNATURE}`;
  await mailOrLog(s, u, "verification", "Verifikasi email akun Ventra Anda", text, ["Verifikasi akun saya", link]);
}

export async function sendReset(s: Services, u: User): Promise<void> {
  const tok = newToken();
  await s.repo.setResetToken(u.id, hashToken(tok), s.config.PASSWORD_RESET_MINUTES);
  const link = `${linkBase(s)}/reset/${tok}`;
  const text =
    `${hello(u)}\n\nKami menerima permintaan untuk mengatur ulang kata sandi akun Ventra Anda. Klik tombol atau link di bawah ini ` +
    `untuk membuat kata sandi baru:\n\n${link}\n\nLink ini hanya bisa dipakai satu kali dan berlaku ${s.config.PASSWORD_RESET_MINUTES} menit. ` +
    `Jika Anda tidak meminta ini, abaikan email ini — kata sandi Anda tidak berubah.\n\n${SIGNATURE}`;
  await mailOrLog(s, u, "password_reset", "Atur ulang kata sandi Ventra Anda", text, ["Buat kata sandi baru", link]);
}
