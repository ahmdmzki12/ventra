import base64
import json
import time
from urllib.parse import parse_qs, urlparse

from fastapi.testclient import TestClient

from conftest import FakeFetcher
from ventra_api.config import Settings
from ventra_api.main import create_app
from ventra_api.pipeline_core import Providers


def jwt(claims):
    enc = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()
    return enc({"alg": "RS256"}) + "." + enc(claims) + ".sig"


class FakeTokenEndpoint:
    def __init__(self):
        self.claims, self.calls = {}, []

    def __call__(self, url, data):
        self.calls.append((url, data))
        return {"id_token": jwt(self.claims)}


def make(tmp_path, base_url="https://ventra.example", **creds):
    s = Settings(app_env="development", data_dir=str(tmp_path), db_path=":memory:", public_base_url="https://ventra.example", **creds)
    tok = FakeTokenEndpoint()
    app = create_app(s, providers=Providers(None, None, FakeFetcher()), oauth_post=tok)
    return TestClient(app, base_url=base_url, follow_redirects=False), tok


GOOGLE = {"google_client_id": "gid", "google_client_secret": "gsecret"}
APPLE = {"apple_client_id": "com.ventra.web", "apple_client_secret": "apple-jwt"}


def start(c, provider):
    r = c.get(f"/api/v1/auth/oauth/{provider}/start")
    assert r.status_code == 302, r.text
    q = {k: v[0] for k, v in parse_qs(urlparse(r.headers["location"]).query).items()}
    return r, q


def test_providers_not_configured_redirects_with_error(tmp_path):
    c, _ = make(tmp_path)
    assert c.get("/api/v1/auth/providers").json() == {"google": False, "apple": False, "dev": True, "mail_dev": True}
    r = c.get("/api/v1/auth/oauth/google/start")
    assert r.status_code == 303 and r.headers["location"] == "/#/oauth-error/not_configured"
    assert c.get("/api/v1/auth/oauth/github/start").headers["location"] == "/#/oauth-error/not_configured"


def test_google_full_flow_creates_session(tmp_path):
    c, tok = make(tmp_path, **GOOGLE)
    assert c.get("/api/v1/auth/providers").json()["google"] is True
    r, q = start(c, "google")
    assert r.headers["location"].startswith("https://accounts.google.com/")
    assert q["redirect_uri"] == "https://ventra.example/api/v1/auth/oauth/google/callback" and q["code_challenge_method"] == "S256"
    tok.claims = {"iss": "https://accounts.google.com", "aud": "gid", "exp": time.time() + 300, "nonce": q["nonce"], "email": "Budi@Gmail.com", "email_verified": True}
    r = c.get("/api/v1/auth/oauth/google/callback", params={"code": "abc", "state": q["state"]})
    assert r.status_code == 303 and r.headers["location"] == "/#/onboarding"      # brand-new account
    assert tok.calls[0][1]["code_verifier"] and tok.calls[0][1]["client_secret"] == "gsecret"
    me = c.get("/api/v1/auth/me").json()["user"]
    assert me["email"] == "budi@gmail.com" and not me["is_guest"]
    # replaying the same state must fail
    r = c.get("/api/v1/auth/oauth/google/callback", params={"code": "abc", "state": q["state"]})
    assert r.headers["location"] == "/#/oauth-error/state_mismatch"


def test_google_rejects_bad_state_nonce_audience_and_unverified_email(tmp_path):
    c, tok = make(tmp_path, **GOOGLE)
    _, q = start(c, "google")
    assert c.get("/api/v1/auth/oauth/google/callback", params={"code": "x", "state": "forged"}).headers["location"].endswith("state_mismatch")
    base = {"iss": "accounts.google.com", "aud": "gid", "exp": time.time() + 300, "email": "x@gmail.com", "email_verified": True}
    for bad, code in (({"nonce": "wrong"}, "invalid_token"), ({"aud": "other"}, "invalid_token"), ({"exp": time.time() - 5}, "invalid_token"), ({"email_verified": False}, "email_unverified")):
        _, q = start(c, "google")
        tok.claims = {**base, "nonce": q["nonce"], **bad}
        r = c.get("/api/v1/auth/oauth/google/callback", params={"code": "x", "state": q["state"]})
        assert r.headers["location"] == f"/#/oauth-error/{code}", bad
    assert c.get("/api/v1/auth/me").status_code == 401


def test_google_login_reuses_existing_account_and_skips_onboarding(tmp_path):
    c, tok = make(tmp_path, **GOOGLE)
    uid = c.post("/api/v1/auth/register", json={"email": "sari@gmail.com", "password": "supersecret1"}).json()["user"]["id"]
    assert c.get("/api/v1/auth/me").json()["user"]["email_verified"] is False
    c.app.state.repo.mark_verified(uid)
    assert c.post("/api/v1/account/onboarding", json={"goal": "both"}, headers={"X-VENTRA": "1"}).status_code == 200
    c.cookies.clear()
    _, q = start(c, "google")
    tok.claims = {"iss": "https://accounts.google.com", "aud": "gid", "exp": time.time() + 300, "nonce": q["nonce"], "email": "sari@gmail.com", "email_verified": True}
    r = c.get("/api/v1/auth/oauth/google/callback", params={"code": "x", "state": q["state"]})
    assert r.headers["location"] == "/#/dashboard"
    assert c.get("/api/v1/auth/me").json()["user"]["id"] == uid


def test_apple_form_post_flow(tmp_path):
    c, tok = make(tmp_path, **APPLE)
    r, q = start(c, "apple")
    assert q["response_mode"] == "form_post" and "samesite=none" in r.headers["set-cookie"].lower() and "secure" in r.headers["set-cookie"].lower()
    tok.claims = {"iss": "https://appleid.apple.com", "aud": "com.ventra.web", "exp": time.time() + 300, "nonce": q["nonce"], "email": "abc@privaterelay.appleid.com", "email_verified": "true"}
    r = c.post("/api/v1/auth/oauth/apple/callback", data={"code": "c1", "state": q["state"]})
    assert r.status_code == 303 and r.headers["location"] == "/#/onboarding"
    assert c.get("/api/v1/auth/me").json()["user"]["email"] == "abc@privaterelay.appleid.com"


def test_user_cancel_redirects(tmp_path):
    c, _ = make(tmp_path, **GOOGLE)
    _, q = start(c, "google")
    r = c.get("/api/v1/auth/oauth/google/callback", params={"error": "access_denied", "state": q["state"]})
    assert r.headers["location"] == "/#/oauth-error/cancelled"


def test_google_login_verifies_an_unverified_password_account(tmp_path):
    c, tok = make(tmp_path, **GOOGLE)
    uid = c.post("/api/v1/auth/register", json={"email": "budi@gmail.com", "password": "supersecret1"}).json()["user"]["id"]
    c.cookies.clear()
    _, q = start(c, "google")
    tok.claims = {"iss": "https://accounts.google.com", "aud": "gid", "exp": time.time() + 300, "nonce": q["nonce"], "email": "budi@gmail.com", "email_verified": True}
    c.get("/api/v1/auth/oauth/google/callback", params={"code": "x", "state": q["state"]})
    me = c.get("/api/v1/auth/me").json()["user"]
    assert me["id"] == uid and me["email_verified"] is True


def test_start_on_another_address_moves_to_the_configured_one_first(tmp_path):
    # page opened on 127.0.0.1 while Google returns to PUBLIC_BASE_URL: the state cookie must be set on that address
    from ventra_api.config import Settings
    from ventra_api.main import create_app
    from ventra_api.pipeline_core import Providers
    from fastapi.testclient import TestClient
    s = Settings(app_env="development", data_dir=str(tmp_path), db_path=":memory:", public_base_url="http://localhost:8000", **GOOGLE)
    c = TestClient(create_app(s, providers=Providers(None, None, FakeFetcher())), base_url="http://127.0.0.1:8000", follow_redirects=False)
    r = c.get("/api/v1/auth/oauth/google/start")
    assert r.status_code == 302 and r.headers["location"] == "http://localhost:8000/api/v1/auth/oauth/google/start"
    assert "set-cookie" not in r.headers
    # a public deployment behind a proxy (different Host) is never redirected in a loop
    c2, _ = make(tmp_path, base_url="http://10.0.0.5:8000", **GOOGLE)
    r2 = c2.get("/api/v1/auth/oauth/google/start")
    assert r2.status_code == 302 and r2.headers["location"].startswith("https://accounts.google.com/")
