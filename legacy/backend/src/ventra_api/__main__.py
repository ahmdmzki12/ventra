"""python -m ventra_api            -> run the server
python -m ventra_api set-plan EMAIL free|pro   -> change a user's plan (no payment system yet)
python -m ventra_api set-admin EMAIL           -> give an account access to the admin page (#/admin)
python -m ventra_api remove-admin EMAIL        -> take that access away
python -m ventra_api setup-email               -> type the Gmail App Password (hidden), test it, save it in .env
python -m ventra_api setup-google              -> paste the Google OAuth Client ID/Secret, save them in .env"""
import os
import socket
import sys

from .config import Settings


def main():
    s = Settings.from_env()
    if len(sys.argv) >= 3 and sys.argv[1] in ("set-admin", "remove-admin"):
        from .db import SqliteRepo
        repo = SqliteRepo(s.db_path)
        email, role = sys.argv[2].strip().lower(), "admin" if sys.argv[1] == "set-admin" else "user"
        u = repo.get_user_by_email(email)
        if not u or u["is_guest"]:
            print("user tidak ditemukan (daftar dulu lewat aplikasi)")
            return
        repo.set_role(email, role)
        repo.audit("admin.role_granted" if role == "admin" else "admin.role_revoked", {"email": "terminal"}, dict(u))
        print(f"{email} sekarang {'ADMIN' if role == 'admin' else 'user biasa'}")
        return
    if len(sys.argv) >= 2 and sys.argv[1] == "setup-email":
        return setup_email(s)
    if len(sys.argv) >= 2 and sys.argv[1] == "setup-google":
        return setup_google(s)
    if len(sys.argv) >= 4 and sys.argv[1] == "set-plan":
        from .db import SqliteRepo
        from .quota import PLAN_MONTHLY_MISSIONS
        if sys.argv[3] not in PLAN_MONTHLY_MISSIONS:
            print("paket harus salah satu: " + ", ".join(PLAN_MONTHLY_MISSIONS))
            return
        n = SqliteRepo(s.db_path).set_plan(sys.argv[2].lower(), sys.argv[3])
        print("updated" if n else "user not found")
        return
    import uvicorn
    # HOST=0.0.0.0 in .env lets other devices on the same Wi-Fi open the app (default: this computer only).
    host, port = os.environ.get("HOST", "127.0.0.1"), int(os.environ.get("PORT", "8000"))
    if host == "0.0.0.0":
        try:
            u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); u.connect(("10.255.255.255", 1)); ip = u.getsockname()[0]; u.close()
            print(f"Ventra bisa dibuka perangkat lain di jaringan yang sama: http://{ip}:{port}")
        except OSError:
            pass
    uvicorn.run("ventra_api.main:app_factory", factory=True, host=host, port=port, reload=False)


def _env_path():
    for cand in (".env", os.path.join("backend", ".env")):
        if os.path.exists(cand):
            return cand
    return ".env"


def setup_email(s):
    """Ask for the SMTP (Gmail App) password without showing it, check it against the server, then save it."""
    import getpass
    import re
    import smtplib
    import ssl
    host, port, user = s.smtp_host or "smtp.gmail.com", s.smtp_port or 587, s.smtp_user
    if not user:
        user = input("Alamat Gmail pengirim: ").strip()
    print(f"Server email: {host}:{port}  ·  akun: {user}")
    print("Buat App Password di https://myaccount.google.com/apppasswords (butuh Verifikasi 2 Langkah).")
    pw = getpass.getpass("Tempel App Password (16 huruf, tidak terlihat saat diketik): ").replace(" ", "").strip()
    if not pw:
        print("Dibatalkan: kata sandi kosong.")
        return
    print("Mengetes login ke server email…")
    try:
        ctx = ssl.create_default_context()
        if port == 465:
            c = smtplib.SMTP_SSL(host, port, timeout=20, context=ctx)
        else:
            c = smtplib.SMTP(host, port, timeout=20); c.ehlo(); c.starttls(context=ctx); c.ehlo()
        c.login(user, pw); c.quit()
    except smtplib.SMTPAuthenticationError:
        print("GAGAL: Gmail menolak login. Pastikan memakai App Password (bukan sandi Gmail biasa) dan alamatnya benar. Tidak ada yang disimpan.")
        return
    except Exception as e:  # network, TLS, ...
        print(f"GAGAL terhubung ke {host}:{port} ({type(e).__name__}). Cek internet lalu coba lagi. Tidak ada yang disimpan.")
        return
    path = _env_path()
    text = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
    def put(t, k, v):
        line = f"{k}={v}"
        return re.sub(rf"(?m)^{k}=.*$", lambda _m: line, t, count=1) if re.search(rf"(?m)^{k}=", t) else t.rstrip("\n") + "\n" + line + "\n"
    for k, v in (("SMTP_HOST", host), ("SMTP_PORT", str(port)), ("SMTP_USER", user), ("SMTP_PASSWORD", pw)):
        text = put(text, k, v)
    if not re.search(r"(?m)^MAIL_FROM=.+", text):
        text = put(text, "MAIL_FROM", f"Ventra <{user}>")
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    print(f"Berhasil! Login email OK dan disimpan di {path}. Restart server Ventra, lalu coba Admin → Sistem & email → Kirim email tes.")


def _put_env(text, k, v):
    import re
    line = f"{k}={v}"
    return re.sub(rf"(?m)^{k}=.*$", lambda _m: line, text, count=1) if re.search(rf"(?m)^{k}=", text) else text.rstrip("\n") + "\n" + line + "\n"


def setup_google(s):
    """Google sign-in: needs an OAuth client from Google Cloud Console (free). Google accepts plain http only for
    localhost, so the app's public address becomes http://localhost:PORT unless it already is a real https domain."""
    import getpass
    import re
    port = os.environ.get("PORT", "8000")
    base = s.public_base_url.rstrip("/")
    if not base.startswith("https://"):
        base = f"http://localhost:{port}"
    cb = base + "/api/v1/auth/oauth/google/callback"
    print("1) Buka https://console.cloud.google.com/apis/credentials  →  Create credentials  →  OAuth client ID")
    print("   (pertama kali: isi 'OAuth consent screen' dulu, tipe External, tambahkan email Anda sebagai Test user)")
    print("2) Application type: Web application")
    print(f"3) Authorized JavaScript origins:  {base}")
    print(f"   Authorized redirect URIs:       {cb}")
    print("4) Klik Create, lalu salin Client ID dan Client secret ke sini.\n")
    cid = input("Client ID: ").strip()
    if not re.fullmatch(r"[0-9]+-[0-9a-z]+\.apps\.googleusercontent\.com", cid):
        print("Client ID tidak valid (harus berakhiran .apps.googleusercontent.com). Tidak ada yang disimpan.")
        return
    sec = getpass.getpass("Client secret (tidak terlihat saat diketik): ").strip()
    if len(sec) < 10:
        print("Client secret kosong/terlalu pendek. Tidak ada yang disimpan.")
        return
    path = _env_path()
    text = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
    for k, v in (("GOOGLE_CLIENT_ID", cid), ("GOOGLE_CLIENT_SECRET", sec), ("PUBLIC_BASE_URL", base)):
        text = _put_env(text, k, v)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    print(f"\nTersimpan di {path}. Restart server, lalu buka {base} (pakai alamat ini persis) dan klik 'Lanjutkan dengan Google'.")


if __name__ == "__main__":
    main()
