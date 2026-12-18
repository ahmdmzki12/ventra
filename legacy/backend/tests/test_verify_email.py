"""Email verification: register -> unverified (blocked) -> link -> verified; expiry, reuse, resend cooldown, name."""
from datetime import datetime, timedelta, timezone

from conftest import FakeLLM, FakeSearch, verify_link_token

H = {"X-VENTRA": "1"}


def new(make_client, email="sinta@example.com", name="  Sinta   Dewi "):
    c, app = make_client(FakeLLM(), FakeSearch())
    r = c.post("/api/v1/auth/register", json={"email": email, "password": "supersecret1", "name": name})
    assert r.status_code == 201
    return c, app, r.json()["user"]


def test_register_sends_link_and_blocks_until_verified(make_client):
    c, app, u = new(make_client)
    assert u["email_verified"] is False and u["name"] == "Sinta Dewi"
    msg = app.state.mailer.outbox[-1]
    assert msg["to"] == "sinta@example.com" and "Halo Sinta Dewi," in msg["text"] and "/#/verify/" in msg["text"]
    assert c.get("/api/v1/auth/me").status_code == 200                       # can still see who is signed in
    assert c.get("/api/v1/missions").json()["error"]["code"] == "EMAIL_UNVERIFIED"
    tok = verify_link_token(c, "sinta@example.com")
    c.cookies.clear()                                                         # link works without being signed in
    assert c.post("/api/v1/auth/verify", json={"token": tok}).status_code == 200
    assert c.post("/api/v1/auth/verify", json={"token": tok}).json()["error"]["code"] == "VERIFY_INVALID"   # single use
    r = c.post("/api/v1/auth/login", json={"email": "sinta@example.com", "password": "supersecret1"})
    assert r.json()["user"]["email_verified"] is True
    assert c.get("/api/v1/missions").status_code == 200


def test_bad_and_expired_links(make_client):
    c, app, u = new(make_client)
    assert c.post("/api/v1/auth/verify", json={"token": "nope"}).status_code == 400
    assert c.post("/api/v1/auth/verify", json={"token": "   "}).status_code == 400
    tok = verify_link_token(c, "sinta@example.com")
    past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    app.state.repo._q("update users set verify_expires=? where id=?", (past, u["id"]), commit=True)
    r = c.post("/api/v1/auth/verify", json={"token": tok})
    assert r.status_code == 410 and r.json()["error"]["code"] == "VERIFY_EXPIRED"
    assert c.get("/api/v1/auth/me").json()["user"]["email_verified"] is False


def test_resend_has_cooldown_and_replaces_old_link(make_client):
    c, app, u = new(make_client)
    old = verify_link_token(c, "sinta@example.com")
    r = c.post("/api/v1/auth/verify/resend", headers=H)
    assert r.status_code == 429 and 0 < r.json()["error"]["details"]["retry_after"] <= 60
    earlier = (datetime.now(timezone.utc) - timedelta(seconds=61)).isoformat()
    app.state.repo._q("update users set verify_sent_at=? where id=?", (earlier, u["id"]), commit=True)
    assert c.post("/api/v1/auth/verify/resend", headers=H).status_code == 200
    new_tok = verify_link_token(c, "sinta@example.com")
    assert new_tok != old and len(app.state.mailer.outbox) == 2
    assert c.post("/api/v1/auth/verify", json={"token": old}).status_code == 400   # old link no longer works
    assert c.post("/api/v1/auth/verify", json={"token": new_tok}).status_code == 200
    assert c.post("/api/v1/auth/verify/resend", headers=H).json()["already_verified"] is True


def test_resend_needs_session_and_csrf_header(make_client):
    c, app, u = new(make_client)
    assert c.post("/api/v1/auth/verify/resend").status_code == 403
    c.cookies.clear()
    assert c.post("/api/v1/auth/verify/resend", headers=H).status_code == 401


def test_guest_and_token_never_stored_in_plain_text(make_client):
    c, app, u = new(make_client)
    tok = verify_link_token(c, "sinta@example.com")
    row = dict(app.state.repo.get_user(u["id"]))
    assert tok not in str(row) and row["verify_hash"]
    g = make_client(FakeLLM(), FakeSearch())[0]
    assert g.post("/api/v1/auth/guest").json()["user"]["email_verified"] is True
