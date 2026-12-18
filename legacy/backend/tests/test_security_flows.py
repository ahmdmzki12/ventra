"""Password reset, stricter email checks, guest limits, IP blocks, mission retry and the new admin tools."""
import re

import pytest

from conftest import FakeLLM, FakeSearch, register
from ventra_api.emailcheck import EmailRejected, check_syntax, validate_email
from ventra_api.mailer import MailError
from ventra_api.providers import ProviderError

H = {"X-VENTRA": "1"}
BS = {"type": "business_starter", "input": {"description": "Saya ingin jualan kopi", "capital": 1000000}}


def reset_token(c, email):
    msgs = [m for m in c.app.state.mailer.outbox if m["to"] == email and "/#/reset/" in m["text"]]
    assert msgs, "no reset email captured"
    return re.search(r"/#/reset/([A-Za-z0-9_\-]+)", msgs[-1]["text"]).group(1)


# ---------- forgot / reset ----------

def test_forgot_and_reset_password_single_use(make_client):
    c, app = make_client(FakeLLM(), FakeSearch())
    register(c, "ana@example.com")
    c.cookies.clear()
    # same answer for known and unknown addresses (no account discovery)
    a = c.post("/api/v1/auth/forgot", json={"email": "ana@example.com"})
    b = c.post("/api/v1/auth/forgot", json={"email": "nobody@example.com"})
    assert a.status_code == b.status_code == 200 and a.json() == b.json()
    tok = reset_token(c, "ana@example.com")
    # token is stored hashed only
    row = app.state.repo.get_user_by_email("ana@example.com")
    assert row["reset_hash"] and tok not in row["reset_hash"]
    chk = c.get(f"/api/v1/auth/reset/{tok}")
    assert chk.status_code == 200 and "•••" in chk.json()["email"]
    assert c.post("/api/v1/auth/reset", json={"token": tok, "password": "short"}).status_code == 422
    assert c.post("/api/v1/auth/reset", json={"token": tok, "password": "brandnewpass9"}).status_code == 200
    # single use
    assert c.post("/api/v1/auth/reset", json={"token": tok, "password": "another1pass"}).status_code == 400
    assert c.get(f"/api/v1/auth/reset/{tok}").status_code == 400
    # old password no longer works, new one does
    assert c.post("/api/v1/auth/login", json={"email": "ana@example.com", "password": "supersecret1"}).status_code == 401
    assert c.post("/api/v1/auth/login", json={"email": "ana@example.com", "password": "brandnewpass9"}).status_code == 200


def test_reset_revokes_existing_sessions_and_expires(make_client):
    c, app = make_client(FakeLLM(), FakeSearch())
    hdr = register(c, "ana@example.com")
    c.cookies.clear()
    c.post("/api/v1/auth/forgot", json={"email": "ana@example.com"})
    tok = reset_token(c, "ana@example.com")
    app.state.repo._q("update users set reset_expires='2000-01-01T00:00:00+00:00' where email='ana@example.com'", commit=True)
    assert c.get(f"/api/v1/auth/reset/{tok}").status_code == 410
    assert c.post("/api/v1/auth/reset", json={"token": tok, "password": "brandnewpass9"}).status_code == 410
    # a fresh link after the cooldown works and logs out old sessions
    app.state.repo._q("update users set reset_sent_at=null where email='ana@example.com'", commit=True)
    c.post("/api/v1/auth/forgot", json={"email": "ana@example.com"})
    tok2 = reset_token(c, "ana@example.com")
    assert tok2 != tok
    assert c.post("/api/v1/auth/reset", json={"token": tok2, "password": "brandnewpass9"}).status_code == 200
    assert c.get("/api/v1/auth/me", headers=hdr).status_code == 401


def test_forgot_has_cooldown_per_account(make_client):
    c, app = make_client(FakeLLM(), FakeSearch())
    register(c, "ana@example.com")
    c.post("/api/v1/auth/forgot", json={"email": "ana@example.com"})
    c.post("/api/v1/auth/forgot", json={"email": "ana@example.com"})
    assert len([m for m in app.state.mailer.outbox if "/#/reset/" in m["text"]]) == 1


def test_email_links_ignore_foreign_host_header(make_client):
    c, app = make_client(FakeLLM(), FakeSearch())
    register(c, "ana@example.com")
    c.post("/api/v1/auth/forgot", json={"email": "ana@example.com"}, headers={"Host": "evil.example.net"})
    text = [m for m in app.state.mailer.outbox if "/#/reset/" in m["text"]][-1]["text"]
    assert "evil.example.net" not in text


# ---------- email validation ----------

@pytest.mark.parametrize("bad", ["a..b@gmail.com", ".a@gmail.com", "a@gmail", "a@-x.com", "a b@gmail.com", "a@localhost", "ana@test.invalid"])
def test_syntax_rejects(bad):
    with pytest.raises(EmailRejected):
        check_syntax(bad)


def test_typo_and_disposable_rejected():
    with pytest.raises(EmailRejected) as e:
        check_syntax("ana@gmial.com")
    assert e.value.code == "EMAIL_TYPO" and "gmail.com" in str(e.value)
    with pytest.raises(EmailRejected) as e:
        check_syntax("ana@mailinator.com")
    assert e.value.code == "EMAIL_DISPOSABLE"
    assert validate_email("  Ana.Putri+x@Gmail.com ", dns=False) == "ana.putri+x@gmail.com"


def test_register_shows_email_errors(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    r = c.post("/api/v1/auth/register", json={"email": "ana@gmial.com", "password": "supersecret1"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "EMAIL_TYPO"


def test_register_when_mail_server_down_keeps_account_and_says_so(make_client):
    c, app = make_client(FakeLLM(), FakeSearch())

    def down(*a, **k):
        raise MailError("connection", "refused")
    app.state.mailer.send = down
    r = c.post("/api/v1/auth/register", json={"email": "ana@example.com", "password": "supersecret1"})
    assert r.status_code == 201 and r.json()["verification_sent"] is False
    errs = c.app.state.repo.list_errors(None, 10)
    assert errs and errs[0]["source"] == "email"


def test_register_rejected_mailbox_is_not_kept(make_client):
    c, app = make_client(FakeLLM(), FakeSearch())

    def nouser(*a, **k):
        raise MailError("recipient", "550 no such user")
    app.state.mailer.send = nouser
    r = c.post("/api/v1/auth/register", json={"email": "ana@example.com", "password": "supersecret1"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "EMAIL_UNDELIVERABLE"
    assert app.state.repo.get_user_by_email("ana@example.com") is None


# ---------- guests ----------

def test_guest_one_account_per_ip(make_client):
    c, app = make_client(FakeLLM(), FakeSearch(), guest_ip_days=30)
    r = c.post("/api/v1/auth/guest")
    assert r.status_code == 201
    c.cookies.clear()
    r2 = c.post("/api/v1/auth/guest")
    assert r2.status_code == 429 and r2.json()["error"]["code"] == "GUEST_LIMIT"
    u = app.state.repo.get_user(r.json()["user"]["id"])
    assert u["created_ip"] == "testclient"


def test_guest_gets_one_mission(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    g = {"Authorization": "Bearer " + c.post("/api/v1/auth/guest").cookies["ventra_session"]}
    m1 = c.post("/api/v1/missions", json=BS, headers=g).json()["id"]
    assert c.post(f"/api/v1/missions/{m1}/run", headers=g).status_code in (200, 202)
    # (the fake LLM fails it; a failed mission does not use up the quota — pretend it finished)
    c.app.state.repo._q("update missions set status='done' where id=?", (m1,), commit=True)
    m2 = c.post("/api/v1/missions", json=BS, headers=g).json()["id"]
    r = c.post(f"/api/v1/missions/{m2}/run", headers=g)
    assert r.status_code == 429 and r.json()["error"]["code"] == "GUEST_LIMIT"
    sub = c.get("/api/v1/subscription", headers=g).json()
    assert sub["plan"] == "tamu" and sub["remaining"] == 0


# ---------- IP blocks ----------

def admin_setup(make_client, llm=None):
    c, app = make_client(llm or FakeLLM(), FakeSearch())
    user = register(c, "user@example.com")
    admin = register(c, "boss@example.com")
    app.state.repo.set_role("boss@example.com", "admin")
    c.cookies.clear()
    return c, app, user, admin


def test_ip_block_flow(make_client):
    c, app, user, admin = admin_setup(make_client)
    assert c.post("/api/v1/admin/ip-blocks", json={"ip": "not-an-ip"}, headers=admin).status_code == 422
    # the admin's own IP cannot be blocked (would lock them out)
    assert c.post("/api/v1/admin/ip-blocks", json={"ip": "testclient"}, headers=admin).status_code in (403, 422)
    assert c.post("/api/v1/admin/ip-blocks", json={"ip": "203.0.113.9", "reason": "spam"}, headers=admin).status_code == 200
    lst = c.get("/api/v1/admin/ip-blocks", headers=admin).json()
    assert lst["blocks"][0]["ip"] == "203.0.113.9"
    # simulate the block hitting this client
    app.state.repo.add_ip_block("testclient", "t", "x")
    r = c.post("/api/v1/auth/guest")
    assert r.status_code == 403 and r.json()["error"]["code"] == "IP_BLOCKED"
    assert c.post("/api/v1/auth/login", json={"email": "user@example.com", "password": "supersecret1"}).status_code == 403
    app.state.repo.remove_ip_block("testclient")
    assert c.delete("/api/v1/admin/ip-blocks/203.0.113.9", headers=admin).status_code == 200
    assert c.delete("/api/v1/admin/ip-blocks/203.0.113.9", headers=admin).status_code == 404
    acts = [e["action"] for e in c.get("/api/v1/admin/audit", headers=admin).json()["entries"]]
    assert "admin.ip_blocked" in acts and "admin.ip_unblocked" in acts


def test_admin_guest_cleanup(make_client):
    c, app, user, admin = admin_setup(make_client)
    for _ in range(3):
        c.cookies.clear()
        c.post("/api/v1/auth/guest")
    c.cookies.clear()
    r = c.post("/api/v1/admin/guests/cleanup", json={"without_missions": True}, headers=admin)
    assert r.status_code == 200 and r.json()["deleted"] == 3
    assert c.get("/api/v1/admin/users", params={"kind": "guest"}, headers=admin).json()["total"] == 0


# ---------- retry ----------

def test_failed_mission_can_be_retried(make_client):
    calls = {"n": 0}

    def flaky(_):
        calls["n"] += 1
        raise ProviderError("LLM provider returned HTTP 503")
    c, app, user, admin = admin_setup(make_client, FakeLLM({"bs_plan": flaky}))
    mid = c.post("/api/v1/missions", json=BS, headers=user).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=user)
    assert c.get(f"/api/v1/missions/{mid}", headers=user).json()["status"] == "failed"
    assert c.post(f"/api/v1/missions/{mid}/retry", headers=user).status_code == 202
    assert calls["n"] == 2                                  # the pipeline really ran again
    ev = c.get(f"/api/v1/admin/missions/{mid}", headers=admin).json()["events"]
    assert any(e["type"] == "mission_retry" for e in ev)
    assert c.post(f"/api/v1/admin/missions/{mid}/retry", headers=admin).status_code == 202
    assert calls["n"] == 3
    # only failed missions; other people's missions are invisible
    draft = c.post("/api/v1/missions", json=BS, headers=user).json()["id"]
    assert c.post(f"/api/v1/missions/{draft}/retry", headers=user).status_code == 409
    other = register(c, "eve@example.com")
    assert c.post(f"/api/v1/missions/{mid}/retry", headers=other).status_code == 404


# ---------- admin tools ----------

def test_admin_system_never_leaks_secrets(make_client):
    c, app, user, admin = admin_setup(make_client)
    r = c.get("/api/v1/admin/system", headers=admin)
    assert r.status_code == 200
    body = r.text
    assert '"x"' not in body.replace('"x":', "")    # gemini/tavily keys are "x" in tests
    j = r.json()
    assert j["email"]["mode"] == "dev" and "password" not in str(j["email"]).replace("password_set", "")
    assert c.get("/api/v1/admin/system", headers=user).status_code == 403


def test_admin_test_email_and_reset_link(make_client):
    c, app, user, admin = admin_setup(make_client)
    r = c.post("/api/v1/admin/test-email", json={}, headers=admin)
    assert r.status_code == 200 and r.json()["to"] == "boss@example.com"
    assert app.state.mailer.outbox[-1]["subject"] == "Tes email Ventra"
    uid = app.state.repo.get_user_by_email("user@example.com")["id"]
    assert c.post(f"/api/v1/admin/users/{uid}/reset-link", headers=admin).status_code == 200
    assert reset_token(c, "user@example.com")

    def down(*a, **k):
        raise MailError("auth", "535")
    app.state.mailer.send = down
    r = c.post("/api/v1/admin/test-email", json={}, headers=admin)
    assert r.status_code == 502 and r.json()["error"]["details"]["kind"] == "auth"


def test_admin_csv_exports_and_filters(make_client):
    c, app, user, admin = admin_setup(make_client)
    c.post("/api/v1/auth/register", json={"email": "cmd@example.com", "password": "supersecret1", "name": "=HYPERLINK(1)"})
    c.cookies.clear()
    r = c.get("/api/v1/admin/export/users.csv", headers=admin)
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    assert "user@example.com" in r.text and "'=HYPERLINK(1)" in r.text and "pw_hash" not in r.text
    a = c.get("/api/v1/admin/export/audit.csv", headers=admin)
    assert a.status_code == 200 and "auth.register" in a.text
    assert c.get("/api/v1/admin/export/users.csv", headers=user).status_code == 403
    v = c.get("/api/v1/admin/users", params={"kind": "unverified"}, headers=admin).json()
    assert [u["email"] for u in v["users"]] == ["cmd@example.com"]
    a2 = c.get("/api/v1/admin/users", params={"kind": "admin"}, headers=admin).json()
    assert [u["email"] for u in a2["users"]] == ["boss@example.com"]
    uid = app.state.repo.get_user_by_email("user@example.com")["id"]
    d = c.get(f"/api/v1/admin/users/{uid}", headers=admin).json()
    assert d["user"]["created_ip"] == "testclient"


# ---------- account self-service ----------

def test_session_endpoint_never_401(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    r = c.get("/api/v1/auth/session")
    assert r.status_code == 200 and r.json() == {"user": None}
    register(c, "ana@example.com")
    assert c.get("/api/v1/auth/session").json()["user"]["email"] == "ana@example.com"


def test_change_name_password_and_delete_account(make_client):
    c, app = make_client(FakeLLM(), FakeSearch())
    hdr = register(c, "ana@example.com")
    assert c.patch("/api/v1/account/profile", json={"name": "<b>"}, headers={**hdr, **H}).status_code == 422
    r = c.patch("/api/v1/account/profile", json={"name": "  Ana   Putri "}, headers={**hdr, **H})
    assert r.status_code == 200 and r.json()["user"]["name"] == "Ana Putri"
    assert c.post("/api/v1/account/password", json={"current": "salah123", "new": "barubaru1"}, headers=hdr).status_code == 403
    r = c.post("/api/v1/account/password", json={"current": "supersecret1", "new": "barubaru1"}, headers=hdr)
    assert r.status_code == 200
    assert c.get("/api/v1/auth/me", headers=hdr).status_code == 401              # old session signed out
    new = {"Authorization": "Bearer " + r.cookies["ventra_session"]}
    assert c.get("/api/v1/auth/me", headers=new).status_code == 200            # this device stays in
    assert c.request("DELETE", "/api/v1/account", json={"confirm": "x@y.z"}, headers=new).status_code == 422
    assert c.request("DELETE", "/api/v1/account", json={"confirm": "ANA@example.com"}, headers=new).status_code == 200
    assert app.state.repo.get_user_by_email("ana@example.com") is None


def test_register_is_rate_limited_per_ip(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    codes = [c.post("/api/v1/auth/register", json={"email": f"u{i}@example.com", "password": "supersecret1"}).status_code for i in range(10)]
    assert codes[:8] == [201] * 8 and codes[8] == 429


def test_static_assets_are_compressed_and_cached(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    r = c.get("/app.js?v=1", headers={"Accept-Encoding": "gzip"})
    if r.status_code == 200:
        assert r.headers.get("content-encoding") == "gzip" and "immutable" in r.headers["cache-control"]
        assert c.get("/").headers["cache-control"] == "no-cache"
