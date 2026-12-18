"""Outgoing email. Without SMTP settings the app runs in *dev mode*: nothing is sent, the message (including the
link) is printed to the server terminal and kept in `outbox` so tests can read it.
Fill SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASSWORD (/ MAIL_FROM) in .env to send real email."""
import html
import logging
import smtplib
import socket
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

log = logging.getLogger("ventra.mail")

# Human explanations for each failure kind (shown to admins; users get a short generic message).
KIND_HELP = {
    "auth": "Login SMTP ditolak. Untuk Gmail, SMTP_PASSWORD harus 'Sandi aplikasi' 16 huruf (bukan kata sandi Gmail biasa) dan verifikasi 2 langkah harus aktif.",
    "connection": "Tidak bisa terhubung ke server SMTP. Periksa SMTP_HOST/SMTP_PORT (Gmail: smtp.gmail.com port 587) dan koneksi internet.",
    "tls": "Gagal membuat koneksi aman (TLS). Pakai port 587 (STARTTLS) atau 465 (SSL).",
    "recipient": "Alamat penerima ditolak oleh server email (alamat tidak ada atau tidak bisa menerima pesan).",
    "sender": "Alamat pengirim (MAIL_FROM) ditolak. Untuk Gmail, MAIL_FROM harus sama dengan SMTP_USER.",
    "smtp": "Server SMTP menolak pesan.",
}


class MailError(Exception):
    def __init__(self, kind: str, detail: str = ""):
        super().__init__(KIND_HELP.get(kind, "Email gagal dikirim."))
        self.kind, self.detail = kind, detail


def build_message(sender, to, subject, text, button=None):
    """Plain text + HTML alternative. `button` = (label, url) renders a big call-to-action button in the HTML part."""
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = sender, to, subject
    msg["Message-ID"] = make_msgid(domain=(sender.split("@")[-1].strip(">") or "ventra.local"))
    msg.set_content(text)
    paras = "".join(f'<p style="margin:0 0 14px">{html.escape(p).replace(chr(10), "<br>")}</p>' for p in text.split("\n\n") if p.strip() and not (button and button[1] in p))
    btn = (f'<p style="margin:22px 0"><a href="{html.escape(button[1], quote=True)}" style="display:inline-block;background:#7668F5;color:#ffffff;'
           f'text-decoration:none;font-weight:700;padding:13px 26px;border-radius:999px">{html.escape(button[0])}</a></p>'
           f'<p style="margin:0 0 14px;font-size:12px;color:#6b7280">Jika tombol tidak berfungsi, salin link ini ke browser:<br>'
           f'<span style="word-break:break-all">{html.escape(button[1])}</span></p>') if button else ""
    msg.add_alternative(
        '<!doctype html><html><body style="margin:0;background:#f5f4ff;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#141833">'
        '<div style="max-width:520px;margin:0 auto;padding:32px 20px"><div style="background:#ffffff;border-radius:20px;padding:28px;border:1px solid #e6e3ff">'
        '<div style="font-weight:800;font-size:20px;color:#252B50;margin-bottom:18px">Ventra</div>'
        f'{paras}{btn}</div><p style="text-align:center;font-size:12px;color:#7668F5;margin-top:16px">From Complexity to Clarity.</p></div></body></html>',
        subtype="html")
    return msg


class DevMailer:
    dev = True
    describe = "Mode dev (email tidak dikirim; link tercetak di Terminal server)"

    def __init__(self):
        self.outbox = []

    def send(self, to: str, subject: str, text: str, button=None) -> None:
        self.outbox.append({"to": to, "subject": subject, "text": text})
        bar = "=" * 64
        print(f"\n{bar}\n[Ventra · mode dev] Email TIDAK benar-benar dikirim. Isinya:\nKepada : {to}\nSubjek : {subject}\n\n{text}\n{bar}\n", flush=True)


class SmtpMailer:
    dev = False

    def __init__(self, host, port, user, password, sender, timeout=20, name="Ventra"):
        self.host, self.port, self.user, self.password, self.timeout = host.strip(), int(port or 587), (user or "").strip(), (password or "").replace(" ", ""), timeout
        addr = (sender or self.user).strip()
        self.sender = addr if "<" in addr else formataddr((name, addr))
        self.describe = f"SMTP {self.host}:{self.port} sebagai {self.user or '(tanpa login)'}"

    def send(self, to: str, subject: str, text: str, button=None) -> None:
        msg = build_message(self.sender, to, subject, text, button)
        ctx = ssl.create_default_context()
        try:
            if self.port == 465:
                s = smtplib.SMTP_SSL(self.host, self.port, timeout=self.timeout, context=ctx)
            else:
                s = smtplib.SMTP(self.host, self.port, timeout=self.timeout)
            with s:
                s.ehlo()
                if self.port != 465:
                    if not s.has_extn("starttls"):
                        raise MailError("tls", "server does not offer STARTTLS")
                    s.starttls(context=ctx)
                    s.ehlo()
                if self.user:
                    s.login(self.user, self.password)
                refused = s.send_message(msg)
                if refused:
                    raise MailError("recipient", str(list(refused))[:200])
        except MailError:
            raise
        except smtplib.SMTPAuthenticationError as e:
            raise MailError("auth", f"{e.smtp_code}") from e
        except smtplib.SMTPRecipientsRefused as e:
            raise MailError("recipient", "recipient refused") from e
        except smtplib.SMTPSenderRefused as e:
            raise MailError("sender", f"{e.smtp_code}") from e
        except (ssl.SSLError, smtplib.SMTPNotSupportedError) as e:
            raise MailError("tls", type(e).__name__) from e
        except (socket.timeout, socket.gaierror, ConnectionError, smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, OSError) as e:
            raise MailError("connection", type(e).__name__) from e
        except smtplib.SMTPException as e:
            raise MailError("smtp", type(e).__name__) from e
        finally:
            log.info("email to %s: %s", to.split("@")[-1], subject)   # domain only, never the body or credentials


def build_mailer(s):
    # A login name without its password cannot work (Gmail refuses): stay in dev mode until the password is set.
    if getattr(s, "smtp_host", "") and not (getattr(s, "smtp_user", "") and not getattr(s, "smtp_password", "")):
        return SmtpMailer(s.smtp_host, s.smtp_port, s.smtp_user, s.smtp_password, s.mail_from)
    return DevMailer()
