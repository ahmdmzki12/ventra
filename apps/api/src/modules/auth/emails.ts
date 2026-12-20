import { curLang, tx, withLang } from "../../lib/i18n.js";
import type { User } from "../../db/schema.js";
import { hashToken, newToken } from "../../lib/crypto.js";
import { KIND_HELP, MailError, type Button } from "../../lib/mailer.js";
import type { Services } from "../../services.js";

const signature = () => tx("— Tim Ventra · From Complexity to Clarity.", "— The Ventra Team · From Complexity to Clarity.");

/** Links in emails always use PUBLIC_BASE_URL, never the request's Host header (a forged Host could send reset links elsewhere). */
export const linkBase = (s: Services) => s.config.PUBLIC_BASE_URL.replace(/\/+$/, "");

const hello = (u: User) => (u.name ? tx(`Halo, ${u.name}.`, `Hello ${u.name},`) : tx("Halo,", "Hello,"));

/** Emails are written in the account's language, or the language of the request that sent them. */
const inUserLang = <T>(u: User, f: () => Promise<T>) => withLang(u.lang === "en" || u.lang === "id" ? u.lang : curLang(), f);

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

export const sendVerification = (s: Services, u: User) => inUserLang(u, () => verification(s, u));
export const sendReset = (s: Services, u: User) => inUserLang(u, () => reset(s, u));

async function verification(s: Services, u: User): Promise<void> {
  const tok = newToken();
  await s.repo.setVerifyToken(u.id, hashToken(tok), s.config.EMAIL_VERIFY_HOURS);
  const link = `${linkBase(s)}/verify/${tok}`;
  const h = s.config.EMAIL_VERIFY_HOURS;
  const text = tx(
    `${hello(u)}\n\nTerima kasih telah mendaftar di Ventra. Untuk menyelesaikan pendaftaran dan mengaktifkan akun Anda, ` +
      `silakan konfirmasi alamat email ini dengan menekan tombol di bawah.\n\n${link}\n\n` +
      `Demi keamanan akun Anda, tautan ini hanya berlaku selama ${h} jam. Apabila Anda tidak merasa ` +
      `membuat akun di Ventra, abaikan email ini; tidak ada tindakan lebih lanjut yang diperlukan.\n\n${signature()}`,
    `${hello(u)}\n\nThank you for signing up for Ventra. To finish signing up and activate your account, ` +
      `please confirm this email address with the button below.\n\n${link}\n\n` +
      `To keep your account secure, this link is valid for ${h} hours only. If you did not create ` +
      `a Ventra account, ignore this email; no further action is needed.\n\n${signature()}`,
  );
  await mailOrLog(
    s,
    u,
    "verification",
    tx("Konfirmasi alamat email Anda - Ventra", "Confirm your email address - Ventra"),
    text,
    [tx("Konfirmasi Email", "Confirm Email"), link],
  );
}

async function reset(s: Services, u: User): Promise<void> {
  const tok = newToken();
  await s.repo.setResetToken(u.id, hashToken(tok), s.config.PASSWORD_RESET_MINUTES);
  const link = `${linkBase(s)}/reset/${tok}`;
  const min = s.config.PASSWORD_RESET_MINUTES;
  const text = tx(
    `${hello(u)}\n\nKami menerima permintaan untuk mengatur ulang kata sandi akun Ventra yang terhubung dengan alamat email ini. ` +
      `Tekan tombol di bawah untuk membuat kata sandi baru.\n\n${link}\n\n` +
      `Tautan ini hanya dapat digunakan satu kali dan berlaku selama ${min} menit. Jika Anda tidak ` +
      `mengajukan permintaan ini, abaikan email ini; kata sandi Anda tetap aman dan tidak berubah.\n\n${signature()}`,
    `${hello(u)}\n\nWe received a request to reset the password of the Ventra account linked to this email address. ` +
      `Press the button below to create a new password.\n\n${link}\n\n` +
      `This link can be used once and is valid for ${min} minutes. If you did not ` +
      `make this request, ignore this email; your password stays safe and unchanged.\n\n${signature()}`,
  );
  await mailOrLog(
    s,
    u,
    "password_reset",
    tx("Permintaan atur ulang kata sandi - Ventra", "Password reset request - Ventra"),
    text,
    [tx("Atur Ulang Kata Sandi", "Reset Password"), link],
  );
}
