import pytest
from PIL import Image

from conftest import FakeLLM, FakeSearch, png_bytes, register, verify_link_token


def test_auth_flow_and_cookie_csrf(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    assert c.get("/api/v1/auth/me").status_code == 401
    r = c.post("/api/v1/auth/register", json={"email": "A@Example.com", "password": "supersecret1"})
    assert r.status_code == 201 and r.json()["user"]["email"] == "a@example.com"
    assert "httponly" in r.headers["set-cookie"].lower()
    assert c.get("/api/v1/auth/me").status_code == 200                       # cookie works for reads
    body = {"type": "smart_purchase", "input": {"url": "https://example.com/x"}}
    assert c.post("/api/v1/missions", json=body).status_code == 403          # cookie + no custom header = CSRF blocked
    assert c.post("/api/v1/missions", json=body, headers={"X-VENTRA": "1"}).json()["error"]["code"] == "EMAIL_UNVERIFIED"
    assert c.post("/api/v1/auth/verify", json={"token": verify_link_token(c, "a@example.com")}).status_code == 200
    assert c.post("/api/v1/missions", json=body, headers={"X-VENTRA": "1"}).status_code == 201
    assert c.post("/api/v1/auth/register", json={"email": "a@example.com", "password": "supersecret1"}).status_code == 409


def test_login_wrong_password_and_rate_limit(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    register(c)
    for _ in range(5):
        assert c.post("/api/v1/auth/login", json={"email": "alice@example.com", "password": "nope-nope"}).status_code == 401
    assert c.post("/api/v1/auth/login", json={"email": "alice@example.com", "password": "supersecret1"}).status_code == 429


def test_weak_password_and_bad_email_rejected(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    assert c.post("/api/v1/auth/register", json={"email": "bad", "password": "supersecret1"}).status_code == 422
    assert c.post("/api/v1/auth/register", json={"email": "a@b.co", "password": "short"}).status_code == 422


def test_guest_session(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    r = c.post("/api/v1/auth/guest")
    assert r.status_code == 201 and r.json()["user"]["is_guest"] and r.json()["user"]["email"] is None


def test_security_headers_present(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    h = c.get("/health").headers
    assert "default-src 'self'" in h["content-security-policy"] and h["x-content-type-options"] == "nosniff"


def test_upload_valid_strips_exif(make_client, tmp_path):
    c, _ = make_client(FakeLLM(), FakeSearch())
    h = register(c)
    r = c.post("/api/v1/uploads", content=png_bytes("blue", exif=True, fmt="JPEG"), headers={**h, "Content-Type": "image/jpeg"})
    assert r.status_code == 201
    import glob
    f = glob.glob(str(tmp_path / "uploads" / "*" / "*.jpg"))[0]
    assert dict(Image.open(f).getexif()) == {}


@pytest.mark.parametrize("ctype,data", [("text/html", b"<html>x</html>"), ("image/png", b"\x89PNG\r\n\x1a\ngarbage"), ("image/png", png_bytes(fmt="JPEG")), ("image/png", b"")])
def test_upload_rejects_bad_files(make_client, ctype, data):
    c, _ = make_client(FakeLLM(), FakeSearch())
    h = register(c)
    r = c.post("/api/v1/uploads", content=data, headers={**h, "Content-Type": ctype})
    assert r.status_code in (400, 413) and r.json()["error"]["code"] == "UPLOAD_REJECTED"


def test_cross_user_isolation(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    a, b = register(c, "alice@example.com"), register(c, "bob@example.com")
    up = c.post("/api/v1/uploads", content=png_bytes(), headers={**a, "Content-Type": "image/png"}).json()["upload_id"]
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [up]}}, headers=a).json()["id"]
    for path in ("", "/events", "/evidence", "/report"):
        assert c.get(f"/api/v1/missions/{mid}{path}", headers=b).status_code == 404
    assert c.post(f"/api/v1/missions/{mid}/run", headers=b).status_code == 404
    assert c.post(f"/api/v1/missions/{mid}/cancel", headers=b).status_code == 404
    r = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"upload_ids": [up]}}, headers=b)
    assert r.status_code == 422                                   # cannot attach someone else's upload
    assert c.get("/api/v1/missions", headers=b).json()["missions"] == []


def test_input_validation(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    h = register(c)
    assert c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {}}, headers=h).status_code == 422
    assert c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "file:///etc/passwd"}}, headers=h).status_code == 422
    assert c.post("/api/v1/missions", json={"type": "business_starter", "input": {"description": "short"}}, headers=h).status_code == 422


def test_provider_not_configured_is_honest_and_does_not_consume_quota(make_client):
    c, _ = make_client(None, None, configured=False)
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "https://example.com/x"}}, headers=h).json()["id"]
    r = c.post(f"/api/v1/missions/{mid}/run", headers=h)
    assert r.status_code == 503 and r.json()["error"]["code"] == "PROVIDER_NOT_CONFIGURED"
    assert c.get("/api/v1/subscription", headers=h).json()["used"] == 0
    assert c.get(f"/api/v1/missions/{mid}", headers=h).json()["status"] == "draft"


def test_quota_enforced_on_start_and_run_twice_conflicts(make_client):
    llm = FakeLLM()            # no handlers -> every run fails fast with a provider error, but still counts as started
    c, _ = make_client(llm, FakeSearch())
    h = register(c)
    ids = [c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"manual": {"product": "iPhone 13", "price": "5000000"}}}, headers=h).json()["id"] for _ in range(6)]
    for mid in ids[:5]:
        assert c.post(f"/api/v1/missions/{mid}/run", headers=h).status_code == 202
    r = c.post(f"/api/v1/missions/{ids[5]}/run", headers=h)
    assert r.status_code == 429 and r.json()["error"]["details"]["limit"] == 5
    sub = c.get("/api/v1/subscription", headers=h).json()
    assert sub["used"] == 5 and sub["remaining"] == 0
    assert c.post(f"/api/v1/missions/{ids[0]}/run", headers=h).status_code == 409   # already finished/failed


def test_cancel_and_delete_account_data(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    h = register(c)
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "https://example.com/x"}}, headers=h).json()["id"]
    assert c.post(f"/api/v1/missions/{mid}/cancel", headers=h).json()["status"] == "cancelled"
    assert c.post(f"/api/v1/missions/{mid}/cancel", headers=h).status_code == 409
    assert c.delete("/api/v1/account/data", headers=h).status_code == 200
    assert c.get("/api/v1/missions", headers=h).json()["missions"] == []
