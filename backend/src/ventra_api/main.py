import hashlib
import threading
import io
import logging
import os
import re
import json
import uuid
from datetime import datetime, timezone
from typing import Literal
from pathlib import Path
from urllib.parse import parse_qs

from fastapi import BackgroundTasks, Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.gzip import GZipMiddleware
from pydantic import BaseModel, ValidationError

from .auth import LoginLimiter, hash_password, hash_token, new_token, verify_password
from .config import Settings
from .db import SqliteRepo
from .errors import ApiError
from .emailcheck import EmailRejected, validate_email
from .mailer import KIND_HELP, MailError, build_mailer
from .actions import email_text as action_email_text, state as action_state
from urllib.parse import urlsplit
import socket as _socket
from .oauth import OAuthError, OAuthFlows
from .mission_state import InvalidTransition, S, transition
from .pipeline_core import Providers
from .providers import SafeFetcher, build_llm, build_reader, build_search
from .quota import PLAN_MONTHLY_MISSIONS, missions_remaining
from .runner import run_pipeline
from .schemas import BusinessStarterInput, MissionCreate, MissionType, SmartPurchaseInput
from .upload_check import validate_upload

COOKIE = "ventra_session"
OAUTH_COOKIE = "ventra_oauth"
OAUTH_PATH = "/api/v1/auth/oauth"
RESEND_COOLDOWN = 60
EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$")
EXT = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}
log = logging.getLogger("ventra")


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class ActionDecision(BaseModel):
    decision: Literal["approve", "reject"]


class Onboarding(BaseModel):
    goal: Literal["business", "smart", "both"] | None = None


class Credentials(BaseModel):
    email: str
    password: str
    name: str | None = None


class VerifyBody(BaseModel):
    token: str


class ForgotBody(BaseModel):
    email: str


class ResetBody(BaseModel):
    token: str
    password: str


class IpBlockBody(BaseModel):
    ip: str
    reason: str | None = None


class TestEmailBody(BaseModel):
    to: str | None = None


class ProfileBody(BaseModel):
    name: str


class PasswordBody(BaseModel):
    current: str = ""
    new: str


class AccountDelete(BaseModel):
    confirm: str = ""


class AdminDelete(BaseModel):
    confirm_email: str


class AdminPlan(BaseModel):
    plan: str


# Upload rejections are shown to the user as-is, so they are mapped to Indonesian here (validate_upload keeps short English codes).
UPLOAD_MSG = {
    "empty file": "File kosong.",
    "file too large": "File terlalu besar.",
    "unsupported file type": "Jenis file tidak didukung. Gunakan PNG, JPEG, atau WebP.",
    "declared type does not match file content": "Isi file tidak sesuai dengan jenisnya. Simpan ulang sebagai PNG atau JPEG lalu coba lagi.",
    "image could not be decoded": "Gambar rusak atau tidak bisa dibaca.",
}


def strip_metadata(mime: str, data: bytes) -> bytes:
    """Re-encode the image so EXIF/location metadata is dropped. Needs Pillow; refuses images Pillow cannot decode."""
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 40_000_000
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        out = io.BytesIO()
        fmt = {"image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WEBP"}[mime]
        if fmt == "JPEG" and img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        img.save(out, format=fmt)
        return out.getvalue()
    except Exception as e:
        raise ValueError("image could not be decoded") from e


def create_app(settings: Settings | None = None, repo=None, providers: Providers | None = None, oauth_post=None, mailer=None) -> FastAPI:
    s = settings or Settings.from_env()
    if not repo:
        if s.db_path and s.db_path != ":memory:":
            os.makedirs(os.path.dirname(os.path.abspath(s.db_path)), exist_ok=True)
        repo = SqliteRepo(s.db_path or ":memory:")
    prov = providers or Providers(build_llm(s), build_search(s), SafeFetcher(s.fetch_timeout, s.fetch_max_bytes), build_reader(s))
    limiter = LoginLimiter()
    oauth = OAuthFlows(s, oauth_post)
    app = FastAPI(title="VENTRA API", version="0.2.0", docs_url="/docs" if s.app_env == "development" else None, redoc_url=None)
    app.add_middleware(GZipMiddleware, minimum_size=1024)     # app.js / styles.css shrink ~70%
    if mailer is None and s.app_env == "production" and not s.smtp_host:
        # The dev mailer prints verification/reset links to the server log: never acceptable in production.
        raise RuntimeError("APP_ENV=production membutuhkan SMTP (SMTP_HOST, SMTP_USER, SMTP_PASSWORD). "
                           "Jalankan: python -m ventra_api setup-email")
    mailer = mailer or build_mailer(s)
    app.state.repo, app.state.settings, app.state.providers, app.state.mailer = repo, s, prov, mailer

    for u in repo.expired_uploads():      # retention: remove expired screenshots at startup
        try:
            os.remove(u["path"])
        except OSError:
            pass
        repo.delete_upload_row(u["id"])

    action_lock = threading.Lock()
    reg_limiter = LoginLimiter(max_fail=max(1, s.register_per_hour), window=3600)      # sign-ups per IP per hour (stops bot floods)

    @app.middleware("http")
    async def headers(request: Request, call_next):
        resp = await call_next(request)
        p = request.url.path
        if not p.startswith("/api/") and "cache-control" not in resp.headers:
            # index.html must always be re-checked (it names the current ?v= asset versions); versioned assets can be cached
            resp.headers["Cache-Control"] = "no-cache" if p in ("/", "/index.html") else ("public, max-age=31536000, immutable" if request.url.query.startswith("v=") else "public, max-age=3600")
        resp.headers["Content-Security-Policy"] = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; "
                                                   "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'") if not request.url.path.startswith("/docs") else ""
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["X-Frame-Options"] = "DENY"
        if not resp.headers["Content-Security-Policy"]:
            del resp.headers["Content-Security-Policy"]
        return resp

    @app.exception_handler(ApiError)
    async def _api_error(_: Request, e: ApiError):
        return JSONResponse(e.body(), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def _val(_: Request, e: RequestValidationError):
        return JSONResponse(ApiError("INVALID_INPUT", "Data yang dikirim tidak valid.", 422, {"errors": [{"loc": list(x["loc"]), "msg": x["msg"]} for x in e.errors()][:5]}).body(), 422)

    def session_user(request: Request) -> dict:
        """Any signed-in account, verified or not (used by /me, logout and the verification endpoints)."""
        tok, cookie = None, False
        h = request.headers.get("authorization", "")
        if h.lower().startswith("bearer "):
            tok = h[7:].strip()
        elif request.cookies.get(COOKIE):
            tok, cookie = request.cookies[COOKIE], True
        if cookie and request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-ventra") != "1":
            raise ApiError("CSRF_BLOCKED", "Permintaan ditolak. Muat ulang halaman lalu coba lagi.", 403)
        u = repo.get_user_by_token(hash_token(tok)) if tok else None
        if not u:
            raise ApiError("UNAUTHENTICATED", "Silakan masuk terlebih dahulu.", 401)
        return dict(u)

    def current_user(request: Request) -> dict:
        """Signed-in account whose email is verified: required for everything else."""
        u = session_user(request)
        if not u["email_verified"]:
            raise ApiError("EMAIL_UNVERIFIED", "Verifikasi email Anda terlebih dahulu.", 403)
        return u

    def admin_user(request: Request) -> dict:
        """Admins only. The role can only be granted from the server terminal (python -m ventra_api set-admin EMAIL)."""
        u = current_user(request)
        if u.get("role") != "admin":
            raise ApiError("FORBIDDEN", "Halaman ini khusus admin.", 403)
        return u

    def ip_of(request: Request | None):
        return (request.client.host if request and request.client else None)

    def audit(action, request=None, actor=None, target=None, **detail):
        try:
            repo.audit(action, actor, target, {k: v for k, v in detail.items() if v is not None} or None, ip_of(request))
        except Exception:
            log.exception("audit write failed")

    def user_view(u):
        return {"id": u["id"], "email": None if u["is_guest"] else u["email"], "is_guest": bool(u["is_guest"]), "plan": u["plan"],
                "onboarded": bool(u["onboarded_at"]), "goal": u["goal"],
                "name": u["name"], "email_verified": bool(u["email_verified"]), "is_admin": u.get("role") == "admin"}

    def new_session(uid) -> str:
        tok = new_token()
        repo.create_session(uid, hash_token(tok), s.session_days)
        return tok

    def set_session_cookie(resp, tok):
        resp.set_cookie(COOKIE, tok, httponly=True, samesite="lax", secure=(s.app_env == "production"), max_age=s.session_days * 86400, path="/")

    def auth_response(uid, status=200, extra=None):
        tok = new_session(uid)
        # The session token travels only in the HttpOnly cookie, never in the body, so page scripts cannot read it.
        resp = JSONResponse({"user": user_view(dict(repo.get_user(uid))), **(extra or {})}, status_code=status)
        set_session_cookie(resp, tok)
        return resp

    @app.get("/health")
    def health():
        return {"status": "ok", "providers_missing": s.missing_providers() if s.app_env == "development" else None}

    def block_check(request):
        if repo.ip_blocked(ip_of(request)):
            raise ApiError("IP_BLOCKED", "Akses dari jaringan ini diblokir. Hubungi admin Ventra jika ini keliru.", 403)

    def own_hosts():
        """Host names that are *this* server: links in emails may use them. Never trust an arbitrary Host header
        (that would let an attacker send someone a reset link pointing at their own site)."""
        hs = {"127.0.0.1", "localhost", (urlsplit(s.public_base_url).hostname or "")}
        try:
            u = _socket.socket(_socket.AF_INET, _socket.SOCK_DGRAM); u.connect(("10.255.255.255", 1)); hs.add(u.getsockname()[0]); u.close()
        except OSError:
            pass
        return hs

    def link_base(request=None):
        base = s.public_base_url.rstrip("/")
        if request is not None:
            host = request.headers.get("host", "")
            name, _, port = host.rpartition(":") if host.count(":") == 1 else (host, "", "")
            ports = {str(urlsplit(s.public_base_url).port or ""), os.environ.get("PORT", "8000"), str(request.url.port or "")}
            if name in own_hosts() and (port or "") in ports | {""}:
                base = f"{request.url.scheme}://{host}"
        return base

    def mail_or_log(u, purpose, subject, text, button):
        """Sends; on failure writes the error log (with the admin-facing explanation) and re-raises MailError."""
        try:
            mailer.send(u["email"], subject, text, button)
        except MailError as e:
            audit("email.failed", None, None, u, kind=purpose, reason=e.kind)
            repo.log_error("email", f"{purpose}: {KIND_HELP.get(e.kind, e.kind)}", None, u.get("id"))
            raise

    @app.post("/api/v1/auth/register", status_code=201)
    def register(c: Credentials, request: Request):
        block_check(request)
        rkey = f"register|{ip_of(request)}"
        if reg_limiter.blocked(rkey):
            raise ApiError("RATE_LIMITED", "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.", 429)
        reg_limiter.fail(rkey)
        try:
            email = validate_email(c.email, dns=s.email_dns_check)
        except EmailRejected as e:
            raise ApiError(e.code, str(e), 422)
        if len(c.password) < 8 or len(c.password) > 200:
            raise ApiError("INVALID_INPUT", "Kata sandi minimal 8 karakter.", 422)
        if repo.get_user_by_email(email):
            raise ApiError("EMAIL_TAKEN", "Email sudah terdaftar.", 409)
        name = re.sub(r"\s+", " ", (c.name or "")).strip()[:80] or None
        uid = repo.create_user(email, hash_password(c.password), name=name, verified=False, ip=ip_of(request))
        u = dict(repo.get_user(uid))
        try:
            send_verification(u, request)
            sent = True
        except MailError as e:
            if e.kind == "recipient":            # the mail server says this mailbox does not exist: do not keep the account
                repo.delete_user(uid)
                raise ApiError("EMAIL_UNDELIVERABLE", "Alamat email ini tidak bisa menerima pesan. Periksa lagi alamatnya.", 422)
            sent = False
        audit("auth.register", request, u, method="email")
        repo.touch_login(uid)
        return auth_response(uid, 201, {"verification_sent": sent})

    def send_verification(u, request=None) -> None:
        tok = new_token()
        repo.set_verify_token(u["id"], hash_token(tok), s.verify_hours)
        link = link_base(request) + "/#/verify/" + tok
        hi = f"Halo {u['name']}," if u.get("name") else "Halo,"
        text = (f"{hi}\n\nTerima kasih sudah mendaftar di Ventra. Klik tombol atau link di bawah ini untuk memverifikasi email Anda "
                f"dan mengaktifkan akun:\n\n{link}\n\nLink ini berlaku {s.verify_hours} jam. Jika Anda tidak merasa mendaftar, abaikan email ini.\n\n"
                "— Ventra · From Complexity to Clarity.")
        mail_or_log(u, "verification", "Verifikasi email akun Ventra Anda", text, ("Verifikasi akun saya", link))

    def send_reset(u, request=None) -> None:
        tok = new_token()
        repo.set_reset_token(u["id"], hash_token(tok), s.reset_minutes)
        link = link_base(request) + "/#/reset/" + tok
        hi = f"Halo {u['name']}," if u.get("name") else "Halo,"
        text = (f"{hi}\n\nKami menerima permintaan untuk mengatur ulang kata sandi akun Ventra Anda. Klik tombol atau link di bawah ini "
                f"untuk membuat kata sandi baru:\n\n{link}\n\nLink ini hanya bisa dipakai satu kali dan berlaku {s.reset_minutes} menit. "
                "Jika Anda tidak meminta ini, abaikan email ini — kata sandi Anda tidak berubah.\n\n— Ventra · From Complexity to Clarity.")
        mail_or_log(u, "password_reset", "Atur ulang kata sandi Ventra Anda", text, ("Buat kata sandi baru", link))

    @app.post("/api/v1/auth/forgot")
    def forgot_password(body: ForgotBody, request: Request):
        """Always the same answer, whether or not the address has an account (no account discovery)."""
        block_check(request)
        email = (body.email or "").strip().lower()[:254]
        key = f"forgot|{ip_of(request)}"
        if limiter.blocked(key):
            raise ApiError("RATE_LIMITED", "Terlalu banyak permintaan. Coba lagi nanti.", 429)
        limiter.fail(key)
        u = repo.get_user_by_email(email) if EMAIL.match(email) else None
        if u and not u["is_guest"]:
            u = dict(u)
            last = u.get("reset_sent_at")
            if not last or (datetime.now(timezone.utc) - datetime.fromisoformat(last)).total_seconds() >= RESEND_COOLDOWN:
                try:
                    send_reset(u, request)
                    audit("auth.reset_requested", request, u)
                except MailError:
                    pass
        else:
            audit("auth.reset_requested", request, {"email": email[:120]}, reason="unknown_email")
        return {"ok": True}

    @app.get("/api/v1/auth/reset/{token}")
    def reset_check(token: str):
        u = repo.get_user_by_reset_hash(hash_token(token.strip())) if token.strip() else None
        if not u:
            raise ApiError("RESET_INVALID", "Link atur ulang tidak valid atau sudah dipakai.", 400)
        if (u["reset_expires"] or "") < iso_now():
            raise ApiError("RESET_EXPIRED", "Link atur ulang sudah kedaluwarsa.", 410)
        e = u["email"]
        return {"ok": True, "email": e[0] + "•••" + e[e.index("@") - 1:] if e.index("@") > 1 else e}

    @app.post("/api/v1/auth/reset")
    def reset_password(body: ResetBody, request: Request):
        u = repo.get_user_by_reset_hash(hash_token(body.token.strip())) if body.token.strip() else None
        if not u:
            raise ApiError("RESET_INVALID", "Link atur ulang tidak valid atau sudah dipakai.", 400)
        if (u["reset_expires"] or "") < iso_now():
            raise ApiError("RESET_EXPIRED", "Link atur ulang sudah kedaluwarsa.", 410)
        if len(body.password) < 8 or len(body.password) > 200:
            raise ApiError("INVALID_INPUT", "Kata sandi minimal 8 karakter.", 422)
        repo.set_password(u["id"], hash_password(body.password))
        audit("auth.password_reset", request, dict(u))
        return {"ok": True}

    @app.post("/api/v1/auth/verify")
    def verify_email(body: VerifyBody, request: Request):
        u = repo.get_user_by_verify_hash(hash_token(body.token.strip())) if body.token.strip() else None
        if not u:
            raise ApiError("VERIFY_INVALID", "Link verifikasi tidak valid atau sudah dipakai.", 400)
        if (u["verify_expires"] or "") < iso_now():
            raise ApiError("VERIFY_EXPIRED", "Link verifikasi sudah kedaluwarsa.", 410)
        repo.mark_verified(u["id"])
        audit("auth.verified", request, dict(u))
        return {"ok": True}

    @app.post("/api/v1/auth/verify/resend")
    def resend_verification(request: Request, user=Depends(session_user)):
        if user["email_verified"]:
            return {"ok": True, "already_verified": True}
        last = user["verify_sent_at"]
        if last:
            wait = RESEND_COOLDOWN - int((datetime.now(timezone.utc) - datetime.fromisoformat(last)).total_seconds())
            if wait > 0:
                raise ApiError("RATE_LIMITED", f"Tunggu {wait} detik sebelum mengirim ulang.", 429, {"retry_after": wait})
        try:
            send_verification(user, request)
        except MailError:
            raise ApiError("EMAIL_FAILED", "Email verifikasi gagal dikirim. Coba lagi sebentar lagi.", 502)
        audit("auth.verify_resent", request, user)
        return {"ok": True, "cooldown": RESEND_COOLDOWN}

    @app.post("/api/v1/auth/login")
    def login(c: Credentials, request: Request):
        block_check(request)
        email = c.email.strip().lower()
        key = f"{email}|{request.client.host if request.client else ''}"
        if limiter.blocked(key):
            audit("auth.login_blocked", request, {"email": email[:120]})
            raise ApiError("RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi nanti.", 429)
        u = repo.get_user_by_email(email)
        if not u or not u["pw_hash"] or not verify_password(c.password, u["pw_hash"]):
            limiter.fail(key)
            audit("auth.login_failed", request, {"id": u["id"] if u else None, "email": email[:120]}, reason="unknown_email" if not u else "wrong_password")
            raise ApiError("INVALID_CREDENTIALS", "Email atau kata sandi salah.", 401)
        limiter.clear(key)
        audit("auth.login", request, dict(u), method="email")
        repo.touch_login(u["id"]); repo.set_last_ip(u["id"], ip_of(request))
        return auth_response(u["id"])

    @app.post("/api/v1/auth/guest", status_code=201)
    def guest(request: Request):
        block_check(request)
        ip = ip_of(request)
        if ip and s.guest_ip_days > 0 and repo.guest_count_by_ip(ip, s.guest_ip_days) >= 1:
            audit("auth.guest_refused", request, {"email": None}, reason="ip_limit")
            raise ApiError("GUEST_LIMIT", "Akun tamu dari jaringan ini sudah pernah dibuat. Daftar gratis untuk melanjutkan — hanya butuh 1 menit.", 429)
        uid = repo.create_user(f"guest-{uuid.uuid4().hex[:12]}@guest.invalid", None, is_guest=True, ip=ip)
        audit("auth.guest", request, dict(repo.get_user(uid)))
        return auth_response(uid, 201)

    # ---- Sign in with Google / Apple ----
    @app.get("/api/v1/auth/providers")
    def auth_providers():
        return {"google": oauth.configured("google"), "apple": oauth.configured("apple"), "dev": s.app_env == "development",
                "mail_dev": bool(getattr(mailer, "dev", False))}

    def oauth_fail(code: str):
        resp = RedirectResponse(f"/#/oauth-error/{code}", status_code=303)
        resp.delete_cookie(OAUTH_COOKIE, path=OAUTH_PATH)
        return resp

    @app.get("/api/v1/auth/oauth/{provider}/start")
    def oauth_start(provider: str, request: Request):
        # The provider returns to PUBLIC_BASE_URL. If the page was opened on another address (127.0.0.1 vs localhost), the
        # state cookie would be set for the wrong host and the callback would fail: move to the configured address first.
        # The target comes from settings, never from the Host header.
        # Only between local aliases (127.0.0.1 <-> localhost): behind a reverse proxy the Host seen here can differ from the
        # public address, and redirecting there would loop.
        pub = urlsplit(s.public_base_url)
        local = {"127.0.0.1", "localhost", "::1"}
        if (provider in ("google", "apple") and oauth.configured(provider) and pub.hostname in local and request.url.hostname in local
                and request.url.netloc != pub.netloc):
            return RedirectResponse(s.public_base_url.rstrip("/") + f"/api/v1/auth/oauth/{provider}/start", status_code=302)
        try:
            url, state = oauth.start(provider)
        except OAuthError as e:
            return oauth_fail(e.code)
        resp = RedirectResponse(url, status_code=302)
        # Apple posts the callback cross-site (form_post), so its state cookie must be SameSite=None (needs HTTPS).
        apple = provider == "apple"
        resp.set_cookie(OAUTH_COOKIE, state, httponly=True, samesite="none" if apple else "lax", secure=apple or s.app_env == "production", max_age=600, path=OAUTH_PATH)
        return resp

    def oauth_complete(provider: str, code: str, state: str, request: Request):
        try:
            email, oname = oauth.finish_profile(provider, code, state, request.cookies.get(OAUTH_COOKIE, ""))
        except OAuthError as e:
            return oauth_fail(e.code)
        if not EMAIL.match(email):
            return oauth_fail("email_unverified")
        u = repo.get_user_by_email(email)
        uid = u["id"] if u else repo.create_user(email, None, name=oname, ip=ip_of(request))
        if u and not u["name"] and oname:
            repo.set_name(uid, oname)
        if u and not u["email_verified"]:      # the provider has verified this address
            repo.mark_verified(uid)
        audit("auth.register" if not u else "auth.login", request, dict(repo.get_user(uid)), method=provider)
        repo.touch_login(uid); repo.set_last_ip(uid, ip_of(request))
        onboarded = bool(dict(repo.get_user(uid))["onboarded_at"])
        resp = RedirectResponse("/#/dashboard" if onboarded else "/#/onboarding", status_code=303)
        resp.delete_cookie(OAUTH_COOKIE, path=OAUTH_PATH)
        set_session_cookie(resp, new_session(uid))
        return resp

    @app.get("/api/v1/auth/oauth/{provider}/callback")
    def oauth_callback_get(provider: str, request: Request, code: str = "", state: str = "", error: str = ""):
        if error:
            return oauth_fail("cancelled")
        return oauth_complete(provider, code, state, request)

    @app.post("/api/v1/auth/oauth/{provider}/callback")
    async def oauth_callback_post(provider: str, request: Request):
        body = (await request.body())[:20000].decode("utf-8", "replace")
        f = {k: v[0] for k, v in parse_qs(body).items()}
        if f.get("error"):
            return oauth_fail("cancelled")
        return oauth_complete(provider, f.get("code", ""), f.get("state", ""), request)

    @app.post("/api/v1/account/onboarding")
    def onboarding(body: Onboarding, user=Depends(current_user)):
        repo.complete_onboarding(user["id"], body.goal)
        return {"user": user_view(dict(repo.get_user(user["id"])))}

    @app.get("/api/v1/auth/session")
    def session_state(request: Request):
        """Like /me, but a visitor who is not signed in is a normal answer (no red 401 in the browser console)."""
        try:
            return {"user": user_view(session_user(request))}
        except ApiError:
            return {"user": None}

    @app.get("/api/v1/auth/me")
    def me(user=Depends(session_user)):
        return {"user": user_view(user)}

    @app.post("/api/v1/auth/logout")
    def logout(request: Request, user=Depends(session_user)):
        h = request.headers.get("authorization", "")
        tok = h[7:].strip() if h.lower().startswith("bearer ") else request.cookies.get(COOKIE, "")
        repo.delete_session(hash_token(tok))
        audit("auth.logout", request, user)
        resp = JSONResponse({"ok": True})
        resp.delete_cookie(COOKIE, path="/")
        return resp

    @app.post("/api/v1/uploads", status_code=201)
    async def upload(request: Request, user=Depends(current_user)):
        if int(request.headers.get("content-length") or 0) > s.max_upload_bytes:
            raise ApiError("UPLOAD_REJECTED", "File terlalu besar.", 413)
        # Read in chunks and stop at the limit: a chunked upload has no Content-Length to check up front.
        buf = bytearray()
        async for chunk in request.stream():
            buf += chunk
            if len(buf) > s.max_upload_bytes:
                raise ApiError("UPLOAD_REJECTED", "File terlalu besar.", 413)
        data = bytes(buf)
        declared = request.headers.get("content-type", "").split(";")[0].strip().lower()
        try:
            mime = validate_upload(declared, data, s.max_upload_bytes)
            data = strip_metadata(mime, data)
        except ValueError as e:
            raise ApiError("UPLOAD_REJECTED", UPLOAD_MSG.get(str(e), "Gambar tidak bisa diproses. Gunakan PNG, JPEG, atau WebP."), 400)
        d = Path(s.data_dir) / "uploads" / user["id"]
        d.mkdir(parents=True, exist_ok=True)
        path = d / f"{uuid.uuid4().hex}{EXT[mime]}"
        path.write_bytes(data)
        uid = repo.add_upload(user["id"], str(path), mime, len(data), hashlib.sha256(data).hexdigest(), s.upload_retention_days)
        return {"upload_id": uid, "mime": mime, "bytes": len(data)}

    def view(m):
        return {k: m[k] for k in ("id", "type", "status", "input", "failure_reason", "question", "created_at", "started_at")}

    def own(mid, user):
        m = repo.get_mission(user["id"], mid)
        if not m:
            raise ApiError("NOT_FOUND", "Misi tidak ditemukan.", 404)
        return m

    @app.post("/api/v1/missions", status_code=201)
    def create_mission(body: MissionCreate, request: Request, user=Depends(current_user)):
        schema = SmartPurchaseInput if body.type == MissionType.SMART_PURCHASE else BusinessStarterInput
        try:
            parsed = schema(**body.input)
        except ValidationError as e:
            raise ApiError("INVALID_INPUT", "Input misi tidak valid.", 422, {"errors": [{"loc": list(x["loc"]), "msg": x["msg"]} for x in e.errors()][:5]})
        if body.type == MissionType.SMART_PURCHASE:
            if len(parsed.upload_ids) > s.max_uploads_per_mission:
                raise ApiError("INVALID_INPUT", "Terlalu banyak screenshot.", 422)
            for uid in parsed.upload_ids:
                if not repo.get_upload(user["id"], uid):
                    raise ApiError("INVALID_INPUT", "Screenshot tidak ditemukan.", 422)
        m = repo.create_mission(user["id"], body.type.value, parsed.model_dump(mode="json"))
        audit("mission.create", request, user, mission=m["id"], type=body.type.value)
        return view(m)

    @app.get("/api/v1/missions")
    def list_missions(user=Depends(current_user)):
        return {"missions": [view(m) for m in repo.list_missions(user["id"])]}

    @app.get("/api/v1/missions/{mid}")
    def get_mission(mid: str, user=Depends(current_user)):
        return view(own(mid, user))

    @app.get("/api/v1/missions/{mid}/events")
    def events(mid: str, after: int = 0, user=Depends(current_user)):
        own(mid, user)
        return {"events": repo.list_events(mid, after)}

    # ---- Human-in-the-loop: actions the agent proposes after a report; each one needs the user's approval ----
    @app.get("/api/v1/missions/{mid}/actions")
    def list_actions(mid: str, user=Depends(current_user)):
        own(mid, user)
        return {"actions": action_state(repo.list_events(mid))}

    @app.post("/api/v1/missions/{mid}/actions/{aid}")
    def decide_action(mid: str, aid: str, body: ActionDecision, request: Request, user=Depends(current_user)):
        m = own(mid, user)
        with action_lock:      # one decision per action, even if the button is pressed twice
            a = next((x for x in action_state(repo.list_events(mid)) if x["id"] == aid), None)
            if not a:
                raise ApiError("NOT_FOUND", "Usulan tindakan tidak ditemukan.", 404)
            if a["status"] in ("approved", "rejected"):
                raise ApiError("ALREADY_DECIDED", "Usulan ini sudah diputuskan.", 409)
            status, result = "rejected", None
            if body.decision == "approve":
                status = "approved"
                if a["kind"] == "email_summary":
                    r = repo.get_report(mid)
                    if not r or user["is_guest"] or not user["email"]:
                        raise ApiError("NOT_AVAILABLE", "Ringkasan tidak bisa dikirim untuk akun ini.", 400)
                    link = f"{link_base(request)}/#/mission/{mid}"
                    name = (((r["report"].get("simple") or {}).get("product") or {}).get("name") or "produk Anda")[:80]
                    try:
                        mail_or_log(user, "action_email", f"Ringkasan Ventra: {name}", action_email_text(r["report"], link), ("Buka laporan lengkap", link))
                        result = {"sent_to": user["email"]}
                    except MailError:
                        status, result = "failed", {"error": "Email belum terkirim. Coba lagi beberapa saat lagi."}
                else:
                    result = {"url": a.get("url"), "message": a.get("preview")}
            from .db import iso, now
            repo.add_event(mid, "action_decided", {"id": aid, "kind": a["kind"], "status": status, "result": result, "at": iso(now())})
        audit("mission.action_" + status, request, user, user, mission=mid, kind=a["kind"])
        return {"action": next(x for x in action_state(repo.list_events(mid)) if x["id"] == aid)}

    @app.get("/api/v1/missions/{mid}/evidence")
    def evidence(mid: str, user=Depends(current_user)):
        own(mid, user)
        return {"evidence": repo.list_evidence(mid)}

    @app.get("/api/v1/missions/{mid}/report")
    def report(mid: str, user=Depends(current_user)):
        m = own(mid, user)
        r = repo.get_report(mid)
        if not r or m["status"] != "completed":
            raise ApiError("NOT_FOUND", "Laporan belum tersedia.", 404, {"status": m["status"], "validation": (r or {}).get("validation")})
        return r

    def launch(m, user, bg: BackgroundTasks, resume: bool):
        missing = s.missing_providers()
        if missing and not (prov.llm and prov.search):
            raise ApiError("PROVIDER_NOT_CONFIGURED", "Layanan AI atau pencarian belum dikonfigurasi di server.", 503, {"missing": missing})
        first = m["started_at"] is None
        if first and user.get("is_guest"):
            if repo.count_guest_missions(user["id"]) >= s.guest_missions:
                raise ApiError("GUEST_LIMIT", f"Akun tamu hanya bisa menjalankan {s.guest_missions} misi. Daftar gratis untuk 5 misi per bulan.", 429,
                               {"limit": s.guest_missions})
        elif first:
            plan = user["plan"]
            if missions_remaining(plan, repo.count_started_this_month(user["id"])) <= 0:
                raise ApiError("QUOTA_EXCEEDED", "Batas misi bulanan Anda sudah tercapai.", 429, {"plan": plan, "limit": PLAN_MONTHLY_MISSIONS.get(plan, 0)})
        if not repo.try_set_status(m["id"], [S.DRAFT, S.WAITING_FOR_INPUT], S.PLANNING):
            raise ApiError("INVALID_STATE_TRANSITION", f"Misi dengan status {m['status']} tidak dapat dijalankan.", 409)
        repo.mark_started(m["id"])
        bg.add_task(run_pipeline, repo, s, prov, m["id"])

    @app.post("/api/v1/missions/{mid}/run", status_code=202)
    def run(mid: str, bg: BackgroundTasks, request: Request, user=Depends(current_user)):
        m = own(mid, user)
        launch(m, user, bg, False)
        audit("mission.run", request, user, mission=mid)
        return {"id": mid, "status": "planning"}

    @app.post("/api/v1/missions/{mid}/input", status_code=202)
    def provide_input(mid: str, body: dict, bg: BackgroundTasks, user=Depends(current_user)):
        m = own(mid, user)
        if m["status"] != "waiting_for_input":
            raise ApiError("INVALID_STATE_TRANSITION", "Misi tidak sedang menunggu input.", 409)
        inp = dict(m["input"])
        if m["type"] == "smart_purchase":
            man = dict(inp.get("manual") or {})
            for k in ("product", "price", "seller", "store_rating", "review_count", "sold", "store_label"):
                if body.get(k) not in (None, ""):
                    man[k] = str(body[k])[:200 if k in ("product", "seller") else 80]
            inp["manual"] = man
        else:
            if body.get("capital") not in (None, ""):
                inp["capital"] = str(body["capital"])[:30]
            a = dict(inp.get("assumptions") or {})
            for k in ("selling_price", "unit_cost", "fixed_costs"):
                if body.get(k) not in (None, ""):
                    a[k] = str(body[k])[:30]
            inp["assumptions"] = a
        repo.update_input(mid, inp)
        launch(repo.get_mission(user["id"], mid), user, bg, True)
        return {"id": mid, "status": "planning"}

    @app.post("/api/v1/missions/{mid}/retry", status_code=202)
    def retry(mid: str, bg: BackgroundTasks, request: Request, user=Depends(current_user)):
        m = own(mid, user)
        if m["status"] != "failed":
            raise ApiError("INVALID_STATE_TRANSITION", "Hanya misi yang gagal yang bisa dicoba lagi.", 409)
        relaunch(m, bg)
        audit("mission.retry", request, user, mission=mid)
        return {"id": mid, "status": "planning"}

    def relaunch(m, bg):
        missing = s.missing_providers()
        if missing and not (prov.llm and prov.search):
            raise ApiError("PROVIDER_NOT_CONFIGURED", "Layanan AI atau pencarian belum dikonfigurasi di server.", 503, {"missing": missing})
        if not repo.reset_mission_for_retry(m["id"]):
            raise ApiError("INVALID_STATE_TRANSITION", "Status misi berubah; coba lagi.", 409)
        bg.add_task(run_pipeline, repo, s, prov, m["id"])

    @app.post("/api/v1/missions/{mid}/cancel")
    def cancel(mid: str, request: Request, user=Depends(current_user)):
        m = own(mid, user)
        try:
            transition(S(m["status"]), S.CANCELLED)
        except InvalidTransition as e:
            raise ApiError("INVALID_STATE_TRANSITION", str(e), 409)
        if not repo.try_set_status(mid, [S(m["status"])], S.CANCELLED):
            raise ApiError("INVALID_STATE_TRANSITION", "Status misi berubah; coba lagi.", 409)
        audit("mission.cancel", request, user, mission=mid)
        return view(own(mid, user))

    @app.get("/api/v1/subscription")
    def subscription(user=Depends(current_user)):
        if user["is_guest"]:
            used = repo.count_guest_missions(user["id"])
            return {"plan": "tamu", "limit": s.guest_missions, "used": used, "remaining": max(0, s.guest_missions - used), "plans": PLAN_MONTHLY_MISSIONS, "guest": True}
        used = repo.count_started_this_month(user["id"])
        return {"plan": user["plan"], "limit": PLAN_MONTHLY_MISSIONS.get(user["plan"], 0), "used": used,
                "remaining": missions_remaining(user["plan"], used), "plans": PLAN_MONTHLY_MISSIONS}

    @app.patch("/api/v1/account/profile")
    def update_profile(body: ProfileBody, request: Request, user=Depends(session_user)):
        name = re.sub(r"\s+", " ", body.name or "").strip()
        if not 2 <= len(name) <= 80 or re.search(r"[<>\x00-\x1f]", name):
            raise ApiError("INVALID_INPUT", "Nama 2–80 karakter, tanpa simbol < atau >.", 422)
        repo.set_name(user["id"], name)
        audit("account.name_changed", request, user)
        return {"user": user_view(dict(repo.get_user(user["id"])))}

    @app.post("/api/v1/account/password")
    def change_password(body: PasswordBody, request: Request, user=Depends(current_user)):
        if user["is_guest"]:
            raise ApiError("FORBIDDEN", "Akun tamu tidak memakai kata sandi.", 403)
        key = f"pwchange|{user['id']}"
        if limiter.blocked(key):
            raise ApiError("RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi dalam 15 menit.", 429)
        if user.get("pw_hash") and not verify_password(body.current or "", user["pw_hash"]):
            limiter.fail(key)
            raise ApiError("WRONG_PASSWORD", "Kata sandi saat ini salah.", 403)
        if not 8 <= len(body.new) <= 200:
            raise ApiError("INVALID_INPUT", "Kata sandi baru minimal 8 karakter.", 422)
        repo.set_password(user["id"], hash_password(body.new))      # signs out every other device
        audit("account.password_changed", request, user)
        return auth_response(user["id"], 200, {"ok": True})        # ...and keeps this one signed in

    @app.delete("/api/v1/account")
    def delete_account(body: AccountDelete, request: Request, user=Depends(session_user)):
        if user.get("role") == "admin":
            raise ApiError("FORBIDDEN", "Akun admin tidak bisa dihapus dari sini. Cabut dulu peran admin lewat Terminal.", 403)
        if not user["is_guest"] and (body.confirm or "").strip().lower() != (user["email"] or "").lower():
            raise ApiError("INVALID_INPUT", "Ketik email akun Anda untuk konfirmasi.", 422)
        audit("account.deleted", request, user)
        for p in repo.delete_user(user["id"]):
            try:
                os.remove(p)
            except OSError:
                pass
        resp = JSONResponse({"ok": True})
        resp.delete_cookie(COOKIE, path="/")
        return resp

    @app.delete("/api/v1/account/data")
    def delete_data(request: Request, user=Depends(current_user)):
        audit("account.data_deleted", request, user)
        for p in repo.delete_user_data(user["id"]):
            try:
                os.remove(p)
            except OSError:
                pass
        return {"ok": True}

    # ---------------- admin ----------------
    def admin_user_view(u):
        return {"id": u["id"], "email": None if u["is_guest"] else u["email"], "name": u.get("name"), "is_guest": bool(u["is_guest"]),
                "plan": u["plan"], "role": u.get("role") or "user", "email_verified": bool(u["email_verified"]),
                "created_at": u["created_at"], "last_login_at": u.get("last_login_at"), "onboarded": bool(u.get("onboarded_at")),
                "goal": u.get("goal"), "missions": u.get("missions"),
                "created_ip": u.get("created_ip"), "last_ip": u.get("last_ip"), "has_password": bool(u.get("pw_hash"))}

    def admin_mission_view(m):
        v = view(m); v["owner_email"] = m.get("owner_email"); v["owner"] = m["owner"]
        return v

    def target_user(uid):
        u = repo.get_user(uid)
        if not u:
            raise ApiError("NOT_FOUND", "User tidak ditemukan.", 404)
        return dict(u)

    def page(limit, offset):
        return max(1, min(int(limit or 25), 100)), max(0, int(offset or 0))

    @app.get("/api/v1/admin/stats")
    def admin_stats(admin=Depends(admin_user)):
        return repo.admin_stats()

    @app.get("/api/v1/admin/users")
    def admin_users(q: str = "", offset: int = 0, limit: int = 25, kind: str = "", admin=Depends(admin_user)):
        lim, off = page(limit, offset)
        total, rows = repo.admin_users(q.strip()[:120] or None, off, lim, kind.strip() or None)
        return {"total": total, "users": [admin_user_view(r) for r in rows]}

    @app.get("/api/v1/admin/users/{uid}")
    def admin_user_detail(uid: str, admin=Depends(admin_user)):
        u = target_user(uid)
        used = repo.count_started_this_month(uid)
        return {"user": admin_user_view({**u, "missions": len(repo.list_missions(uid, 1000))}),
                "ip_blocked": {"created": repo.ip_blocked(u.get("created_ip")), "last": repo.ip_blocked(u.get("last_ip"))},
                "usage": {"used": used, "limit": PLAN_MONTHLY_MISSIONS.get(u["plan"], 0)},
                "missions": [view(m) for m in repo.list_missions(uid, 20)],
                "activity": repo.list_audit(user_id=uid, limit=30)}

    @app.delete("/api/v1/admin/users/{uid}")
    def admin_delete_user(uid: str, body: AdminDelete, request: Request, admin=Depends(admin_user)):
        u = target_user(uid)
        if uid == admin["id"]:
            raise ApiError("FORBIDDEN", "Anda tidak bisa menghapus akun Anda sendiri.", 403)
        if u.get("role") == "admin":
            raise ApiError("FORBIDDEN", "Akun admin tidak bisa dihapus dari sini. Cabut perannya dulu lewat terminal.", 403)
        if body.confirm_email.strip().lower() != (u["email"] or "").lower():
            raise ApiError("CONFIRMATION_MISMATCH", "Email konfirmasi tidak cocok.", 422)
        n = len(repo.list_missions(uid, 1000))
        for p in repo.delete_user(uid):
            try:
                os.remove(p)
            except OSError:
                pass
        audit("admin.user_deleted", request, admin, u, missions_deleted=n)
        return {"ok": True}

    @app.post("/api/v1/admin/users/{uid}/plan")
    def admin_set_plan(uid: str, body: AdminPlan, request: Request, admin=Depends(admin_user)):
        u = target_user(uid)
        if body.plan not in PLAN_MONTHLY_MISSIONS:
            raise ApiError("INVALID_INPUT", "Paket tidak dikenal.", 422)
        repo.set_plan_by_id(uid, body.plan)
        audit("admin.plan_changed", request, admin, u, old=u["plan"], new=body.plan)
        return {"user": admin_user_view(target_user(uid))}

    @app.post("/api/v1/admin/users/{uid}/verify")
    def admin_verify(uid: str, request: Request, admin=Depends(admin_user)):
        u = target_user(uid)
        repo.mark_verified(uid)
        audit("admin.user_verified", request, admin, u)
        return {"user": admin_user_view(target_user(uid))}

    @app.post("/api/v1/admin/users/{uid}/resend")
    def admin_resend(uid: str, request: Request, admin=Depends(admin_user)):
        u = target_user(uid)
        if u["email_verified"] or u["is_guest"]:
            raise ApiError("INVALID_STATE", "Akun ini sudah terverifikasi.", 409)
        try:
            send_verification(u, request)
        except MailError as e:
            raise ApiError("EMAIL_FAILED", str(e), 502, {"kind": e.kind})
        audit("admin.verify_resent", request, admin, u)
        return {"ok": True}

    @app.post("/api/v1/admin/users/{uid}/revoke")
    def admin_revoke(uid: str, request: Request, admin=Depends(admin_user)):
        u = target_user(uid)
        if uid == admin["id"]:
            raise ApiError("FORBIDDEN", "Gunakan tombol Keluar untuk akun Anda sendiri.", 403)
        n = repo.revoke_sessions(uid)
        audit("admin.sessions_revoked", request, admin, u, sessions=n)
        return {"ok": True, "sessions": n}

    @app.post("/api/v1/admin/users/{uid}/reset-link")
    def admin_reset_link(uid: str, request: Request, admin=Depends(admin_user)):
        u = target_user(uid)
        if u["is_guest"]:
            raise ApiError("INVALID_STATE", "Akun tamu tidak punya email.", 409)
        try:
            send_reset(u, request)
        except MailError as e:
            raise ApiError("EMAIL_FAILED", str(e), 502)
        audit("admin.reset_sent", request, admin, u)
        return {"ok": True}

    # ---- IP blocks & guests ----
    def valid_ip(ip):
        import ipaddress
        try:
            return str(ipaddress.ip_address(ip.strip()))
        except ValueError:
            raise ApiError("INVALID_INPUT", "Alamat IP tidak valid.", 422)

    @app.get("/api/v1/admin/ip-blocks")
    def admin_ip_blocks(request: Request, admin=Depends(admin_user)):
        return {"blocks": repo.list_ip_blocks(), "guest_ips": repo.guest_ips(), "your_ip": ip_of(request)}

    @app.post("/api/v1/admin/ip-blocks")
    def admin_block_ip(body: IpBlockBody, request: Request, admin=Depends(admin_user)):
        ip = valid_ip(body.ip)
        if ip == ip_of(request):
            raise ApiError("FORBIDDEN", "Itu IP Anda sendiri — memblokirnya akan mengunci Anda keluar.", 403)
        repo.add_ip_block(ip, (body.reason or "").strip()[:200] or None, admin["email"])
        audit("admin.ip_blocked", request, admin, None, ip_address=ip, reason=(body.reason or "")[:200] or None)
        return {"ok": True}

    @app.delete("/api/v1/admin/ip-blocks/{ip}")
    def admin_unblock_ip(ip: str, request: Request, admin=Depends(admin_user)):
        ip = valid_ip(ip)
        if not repo.remove_ip_block(ip):
            raise ApiError("NOT_FOUND", "IP ini tidak sedang diblokir.", 404)
        audit("admin.ip_unblocked", request, admin, None, ip_address=ip)
        return {"ok": True}

    @app.post("/api/v1/admin/guests/cleanup")
    def admin_cleanup_guests(request: Request, body: dict | None = None, admin=Depends(admin_user)):
        b = body or {}
        days = b.get("older_days")
        ids = repo.guest_ids(older_days=int(days) if days not in (None, "") else None, ip=(b.get("ip") or None), without_missions=bool(b.get("without_missions")))
        for uid in ids:
            for p in repo.delete_user(uid):
                try:
                    os.remove(p)
                except OSError:
                    pass
        audit("admin.guests_deleted", request, admin, None, count=len(ids), ip_address=b.get("ip") or None)
        return {"ok": True, "deleted": len(ids)}

    # ---- system status & email test ----
    @app.get("/api/v1/admin/system")
    def admin_system(request: Request, admin=Depends(admin_user)):
        return {
            "app_env": s.app_env, "public_base_url": s.public_base_url, "link_base": link_base(request),
            "llm": {"configured": s.llm_configured(), "provider": s.llm_provider or None, "model": s.llm_text_model or None,
                    "vision_model": s.llm_vision_model or None, "fallbacks": [m for m in (s.llm_fallback_models or "").split(",") if m.strip()]},
            "search": {"configured": s.search_configured(), "provider": s.search_provider or None},
            "email": {"mode": "dev" if getattr(mailer, "dev", False) else "smtp", "describe": getattr(mailer, "describe", ""),
                      "smtp_host": s.smtp_host or None, "smtp_port": s.smtp_port, "smtp_user": s.smtp_user or None,
                      "password_set": bool(s.smtp_password), "from": s.mail_from or s.smtp_user or None, "dns_check": s.email_dns_check},
            "oauth": {"google": oauth.configured("google"), "apple": oauth.configured("apple")},
            "limits": {"plans": PLAN_MONTHLY_MISSIONS, "guest_missions": s.guest_missions, "guest_per_ip_days": s.guest_ip_days,
                       "verify_hours": s.verify_hours, "reset_minutes": s.reset_minutes, "session_days": s.session_days},
            "your_ip": ip_of(request),
        }

    @app.post("/api/v1/admin/test-email")
    def admin_test_email(body: TestEmailBody, request: Request, admin=Depends(admin_user)):
        to = (body.to or admin["email"]).strip().lower()
        if not EMAIL.match(to):
            raise ApiError("INVALID_INPUT", "Email tujuan tidak valid.", 422)
        text = ("Halo,\n\nIni email tes dari panel admin Ventra. Jika Anda menerima pesan ini, pengiriman email (SMTP) sudah berfungsi.\n\n"
                "— Ventra · From Complexity to Clarity.")
        try:
            mailer.send(to, "Tes email Ventra", text, None)
        except MailError as e:
            repo.log_error("email", f"test: {KIND_HELP.get(e.kind, e.kind)}", None, admin["id"])
            audit("admin.test_email", request, admin, {"email": to}, ok=False, reason=e.kind)
            raise ApiError("EMAIL_FAILED", str(e), 502, {"kind": e.kind})
        audit("admin.test_email", request, admin, {"email": to}, ok=True)
        return {"ok": True, "to": to, "dev": bool(getattr(mailer, "dev", False))}

    # ---- CSV exports ----
    def csv_response(name, header, rows):
        import csv
        from fastapi.responses import Response
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(header)
        for r in rows:
            # neutralise spreadsheet formulas (=, +, -, @) in user-controlled text
            w.writerow([("'" + str(v)) if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else ("" if v is None else v) for v in r])
        return Response("\ufeff" + buf.getvalue(), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})

    @app.get("/api/v1/admin/export/users.csv")
    def admin_export_users(kind: str = "", admin=Depends(admin_user)):
        _, rows = repo.admin_users(None, 0, 100000, kind or None)
        return csv_response("ventra-users.csv", ["id", "email", "nama", "tamu", "admin", "terverifikasi", "paket", "misi", "daftar", "login_terakhir", "ip_daftar", "ip_terakhir"],
                            [[u["id"], None if u["is_guest"] else u["email"], u.get("name"), int(u["is_guest"]), int(u.get("role") == "admin"), u["email_verified"],
                              u["plan"], u["missions"], u["created_at"], u.get("last_login_at"), u.get("created_ip"), u.get("last_ip")] for u in rows])

    @app.get("/api/v1/admin/export/audit.csv")
    def admin_export_audit(action: str = "", q: str = "", admin=Depends(admin_user)):
        rows = repo.list_audit(action.strip()[:40] or None, q.strip()[:120] or None, None, None, 20000)
        return csv_response("ventra-log-aktivitas.csv", ["id", "waktu", "aktivitas", "pelaku", "target", "detail", "ip"],
                            [[e["id"], e["at"], e["action"], e["actor_email"], e["target_email"], json.dumps(e["detail"], ensure_ascii=False) if e["detail"] else "", e["ip"]] for e in rows])

    @app.post("/api/v1/admin/missions/{mid}/retry", status_code=202)
    def admin_retry(mid: str, bg: BackgroundTasks, request: Request, admin=Depends(admin_user)):
        m = repo.get_mission_any(mid)
        if not m:
            raise ApiError("NOT_FOUND", "Misi tidak ditemukan.", 404)
        if m["status"] != "failed":
            raise ApiError("INVALID_STATE_TRANSITION", "Hanya misi yang gagal yang bisa dijalankan ulang.", 409)
        relaunch(m, bg)
        owner = repo.get_user(m["owner"])
        audit("admin.mission_retried", request, admin, dict(owner) if owner else None, mission=mid)
        return {"ok": True}

    @app.get("/api/v1/admin/missions")
    def admin_missions(status: str = "", q: str = "", offset: int = 0, limit: int = 25, admin=Depends(admin_user)):
        lim, off = page(limit, offset)
        total, rows = repo.admin_missions(status or None, q.strip()[:120] or None, off, lim)
        return {"total": total, "missions": [admin_mission_view(m) for m in rows]}

    @app.get("/api/v1/admin/missions/{mid}")
    def admin_mission(mid: str, admin=Depends(admin_user)):
        m = repo.get_mission_any(mid)
        if not m:
            raise ApiError("NOT_FOUND", "Misi tidak ditemukan.", 404)
        owner = repo.get_user(m["owner"])
        r = repo.get_report(mid)
        return {"mission": {**view(m), "owner": m["owner"], "owner_email": owner["email"] if owner else None},
                "events": repo.list_events(mid, 0)[-200:], "report": r["report"] if r and m["status"] == "completed" else None,
                "validation": r.get("validation") if r else None}

    @app.post("/api/v1/admin/missions/{mid}/cancel")
    def admin_cancel(mid: str, request: Request, admin=Depends(admin_user)):
        m = repo.get_mission_any(mid)
        if not m:
            raise ApiError("NOT_FOUND", "Misi tidak ditemukan.", 404)
        try:
            transition(S(m["status"]), S.CANCELLED)
        except InvalidTransition as e:
            raise ApiError("INVALID_STATE_TRANSITION", str(e), 409)
        if not repo.try_set_status(mid, [S(m["status"])], S.CANCELLED):
            raise ApiError("INVALID_STATE_TRANSITION", "Status misi berubah; coba lagi.", 409)
        owner = repo.get_user(m["owner"])
        audit("admin.mission_cancelled", request, admin, dict(owner) if owner else None, mission=mid)
        return {"ok": True}

    @app.get("/api/v1/admin/audit")
    def admin_audit(action: str = "", q: str = "", before: int = 0, admin=Depends(admin_user)):
        return {"entries": repo.list_audit(action.strip()[:40] or None, q.strip()[:120] or None, None, before or None, 50)}

    @app.get("/api/v1/admin/errors")
    def admin_errors(before: int = 0, admin=Depends(admin_user)):
        return {"errors": repo.list_errors(before or None, 50)}

    static = Path(__file__).parent / "static"
    if static.is_dir():
        app.mount("/", StaticFiles(directory=str(static), html=True), name="static")
    return app


def app_factory():
    return create_app()
