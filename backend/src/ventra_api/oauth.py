"""Sign in with Google / Apple (OAuth 2.0 authorization-code flow, server side).

The ID token is taken straight from the provider's token endpoint over TLS (server-to-server), so its
claims are trusted without a local signature check (OpenID Connect Core 3.1.3.7). We still check
issuer, audience, expiry, nonce and that the email is verified.

Apple needs a client secret that is a JWT signed with your Apple key. Generate it yourself (valid up to
6 months) and put it in APPLE_CLIENT_SECRET; this keeps the app free of crypto dependencies.
"""
import base64
import hashlib
import json
import secrets
import time
from urllib.parse import urlencode

import httpx

PROVIDERS = {
    "google": {
        "auth_url": "https://accounts.google.com/o/oauth2/v2/auth",
        "token_url": "https://oauth2.googleapis.com/token",
        "issuers": ("https://accounts.google.com", "accounts.google.com"),
        "scope": "openid email profile",
    },
    "apple": {
        "auth_url": "https://appleid.apple.com/auth/authorize",
        "token_url": "https://appleid.apple.com/auth/token",
        "issuers": ("https://appleid.apple.com",),
        "scope": "name email",
    },
}
STATE_TTL = 600


class OAuthError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _b64url(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def decode_jwt_payload(token: str) -> dict:
    try:
        part = token.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    except Exception:
        raise OAuthError("invalid_token")


def default_post(url: str, data: dict) -> dict:
    r = httpx.post(url, data=data, headers={"Accept": "application/json"}, timeout=10.0)
    if r.status_code != 200:
        raise OAuthError("exchange_failed")
    return r.json()


class OAuthFlows:
    """Keeps pending sign-in attempts in memory (per process), like LoginLimiter."""

    def __init__(self, settings, post=None):
        self.s, self.post, self.pending = settings, post or default_post, {}

    def creds(self, provider: str):
        s = self.s
        if provider == "google":
            return s.google_client_id, s.google_client_secret
        if provider == "apple":
            return s.apple_client_id, s.apple_client_secret
        return "", ""

    def configured(self, provider: str) -> bool:
        cid, secret = self.creds(provider)
        return provider in PROVIDERS and bool(cid and secret)

    def redirect_uri(self, provider: str) -> str:
        return self.s.public_base_url.rstrip("/") + f"/api/v1/auth/oauth/{provider}/callback"

    def start(self, provider: str) -> tuple[str, str]:
        """Returns (authorization URL, state). The state must also be set as a cookie on the browser."""
        if not self.configured(provider):
            raise OAuthError("not_configured")
        now = time.time()
        for k in [k for k, v in self.pending.items() if now - v["t"] > STATE_TTL]:
            self.pending.pop(k, None)
        if len(self.pending) > 5000:
            raise OAuthError("busy")
        state, nonce, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(24), secrets.token_urlsafe(48)
        self.pending[state] = {"provider": provider, "nonce": nonce, "verifier": verifier, "t": now}
        p, (cid, _) = PROVIDERS[provider], self.creds(provider)
        q = {"client_id": cid, "redirect_uri": self.redirect_uri(provider), "response_type": "code", "scope": p["scope"], "state": state, "nonce": nonce}
        if provider == "google":
            q.update(code_challenge=_b64url(hashlib.sha256(verifier.encode()).digest()), code_challenge_method="S256", prompt="select_account")
        else:
            q.update(response_mode="form_post")   # Apple requires form_post when asking for name/email
        return p["auth_url"] + "?" + urlencode(q), state

    def finish(self, provider: str, code: str, state: str, cookie_state: str) -> str:
        """Validates the callback and returns the verified email address."""
        return self.finish_profile(provider, code, state, cookie_state)[0]

    def finish_profile(self, provider: str, code: str, state: str, cookie_state: str):
        """Like finish(), plus the display name the provider shares (or None)."""
        if not state or not cookie_state or not secrets.compare_digest(state, cookie_state):
            raise OAuthError("state_mismatch")
        pend = self.pending.pop(state, None)
        if not pend or pend["provider"] != provider or time.time() - pend["t"] > STATE_TTL:
            raise OAuthError("state_mismatch")
        if not code:
            raise OAuthError("cancelled")
        cid, secret = self.creds(provider)
        data = {"grant_type": "authorization_code", "code": code, "redirect_uri": self.redirect_uri(provider), "client_id": cid, "client_secret": secret}
        if provider == "google":
            data["code_verifier"] = pend["verifier"]
        try:
            tok = self.post(PROVIDERS[provider]["token_url"], data)
        except OAuthError:
            raise
        except Exception:
            raise OAuthError("exchange_failed")
        c = decode_jwt_payload(str(tok.get("id_token", "")))
        if c.get("iss") not in PROVIDERS[provider]["issuers"]:
            raise OAuthError("invalid_token")
        aud = c.get("aud")
        if not (aud == cid or (isinstance(aud, list) and cid in aud)):
            raise OAuthError("invalid_token")
        if not isinstance(c.get("exp"), (int, float)) or c["exp"] < time.time():
            raise OAuthError("invalid_token")
        if c.get("nonce") != pend["nonce"]:
            raise OAuthError("invalid_token")
        email = str(c.get("email") or "").strip().lower()
        if not email or c.get("email_verified") not in (True, "true"):
            raise OAuthError("email_unverified")
        name = " ".join(str(c.get("name") or "").split())[:80] or None
        return email, name
