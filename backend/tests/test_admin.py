"""Admin page API: access control, user management, missions, audit + error logs."""
import os
import subprocess
import sys

from conftest import FakeLLM, FakeSearch, register
from ventra_api.providers import ProviderError

H = {"X-VENTRA": "1"}


def setup(make_client, llm=None):
    c, app = make_client(llm or FakeLLM(), FakeSearch())
    user = register(c, "user@example.com")
    admin = register(c, "boss@example.com")
    app.state.repo.set_role("boss@example.com", "admin")
    c.cookies.clear()
    return c, app, user, admin


def uid_of(app, email):
    return app.state.repo.get_user_by_email(email)["id"]


def test_only_admins_get_in(make_client):
    c, app, user, admin = setup(make_client)
    for path in ("/api/v1/admin/stats", "/api/v1/admin/users", "/api/v1/admin/missions", "/api/v1/admin/audit", "/api/v1/admin/errors"):
        assert c.get(path).status_code == 401, path
        assert c.get(path, headers=user).status_code == 403, path
        assert c.get(path, headers=admin).status_code == 200, path
    assert c.get("/api/v1/auth/me", headers=admin).json()["user"]["is_admin"] is True
    assert c.get("/api/v1/auth/me", headers=user).json()["user"]["is_admin"] is False
    # an unverified admin is still blocked (verification comes first)
    app.state.repo._q("update users set email_verified=0 where email='boss@example.com'", commit=True)
    assert c.get("/api/v1/admin/stats", headers=admin).status_code == 403


def test_user_list_never_exposes_secrets_and_search_works(make_client):
    c, app, user, admin = setup(make_client)
    r = c.get("/api/v1/admin/users", params={"q": "user@"}, headers=admin).json()
    assert r["total"] == 1 and r["users"][0]["email"] == "user@example.com"
    text = c.get("/api/v1/admin/users", headers=admin).text
    for secret in ("pw_hash", "verify_hash", "$scrypt", "token"):
        assert secret not in text
    d = c.get(f"/api/v1/admin/users/{uid_of(app, 'user@example.com')}", headers=admin).json()
    assert d["user"]["email_verified"] is True and d["usage"]["limit"] == 5
    assert any(a["action"] == "auth.register" for a in d["activity"])


def test_delete_user_requires_typed_email_and_removes_everything(make_client):
    c, app, user, admin = setup(make_client)
    uid = uid_of(app, "user@example.com")
    mid = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "https://example.com/x"}}, headers=user).json()["id"]
    assert c.request("DELETE", f"/api/v1/admin/users/{uid}", json={"confirm_email": "salah@example.com"}, headers=admin).status_code == 422
    assert c.request("DELETE", f"/api/v1/admin/users/{uid}", json={"confirm_email": " USER@example.com "}, headers=admin).status_code == 200
    assert app.state.repo.get_user(uid) is None and app.state.repo.get_mission_any(mid) is None
    assert c.get("/api/v1/auth/me", headers=user).status_code == 401          # their sessions are gone too
    log = c.get("/api/v1/admin/audit", params={"action": "admin."}, headers=admin).json()["entries"]
    assert log[0]["action"] == "admin.user_deleted" and log[0]["target_email"] == "user@example.com" and log[0]["actor_email"] == "boss@example.com"
    assert log[0]["detail"]["missions_deleted"] == 1


def test_admin_cannot_delete_self_or_other_admins(make_client):
    c, app, user, admin = setup(make_client)
    me = uid_of(app, "boss@example.com")
    assert c.request("DELETE", f"/api/v1/admin/users/{me}", json={"confirm_email": "boss@example.com"}, headers=admin).status_code == 403
    app.state.repo.set_role("user@example.com", "admin")
    other = uid_of(app, "user@example.com")
    assert c.request("DELETE", f"/api/v1/admin/users/{other}", json={"confirm_email": "user@example.com"}, headers=admin).status_code == 403
    assert c.post(f"/api/v1/admin/users/{me}/revoke", headers=admin).status_code == 403


def test_plan_verify_resend_revoke(make_client):
    c, app, user, admin = setup(make_client)
    uid = uid_of(app, "user@example.com")
    assert c.post(f"/api/v1/admin/users/{uid}/plan", json={"plan": "gold"}, headers=admin).status_code == 422
    assert c.post(f"/api/v1/admin/users/{uid}/plan", json={"plan": "pro"}, headers=admin).json()["user"]["plan"] == "pro"
    c.post("/api/v1/auth/register", json={"email": "baru@example.com", "password": "supersecret1"}); c.cookies.clear()
    nid = uid_of(app, "baru@example.com")
    n0 = len(app.state.mailer.outbox)
    assert c.post(f"/api/v1/admin/users/{nid}/resend", headers=admin).status_code == 200 and len(app.state.mailer.outbox) == n0 + 1
    assert c.post(f"/api/v1/admin/users/{nid}/verify", headers=admin).json()["user"]["email_verified"] is True
    assert c.post(f"/api/v1/admin/users/{nid}/resend", headers=admin).status_code == 409
    assert c.post(f"/api/v1/admin/users/{uid}/revoke", headers=admin).json()["sessions"] >= 1
    assert c.get("/api/v1/auth/me", headers=user).status_code == 401
    actions = [e["action"] for e in c.get("/api/v1/admin/audit", headers=admin).json()["entries"]]
    for a in ("admin.plan_changed", "admin.verify_resent", "admin.user_verified", "admin.sessions_revoked"):
        assert a in actions


def test_login_events_are_logged_without_passwords(make_client):
    c, app, user, admin = setup(make_client)
    c.post("/api/v1/auth/login", json={"email": "user@example.com", "password": "wrong-password-xyz"})
    c.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "secret-guess-123"})
    c.post("/api/v1/auth/login", json={"email": "user@example.com", "password": "supersecret1"})
    r = c.get("/api/v1/admin/audit", params={"action": "auth.login"}, headers=admin)
    entries = r.json()["entries"]
    assert [e["action"] for e in entries[:3]] == ["auth.login", "auth.login_failed", "auth.login_failed"]
    assert entries[1]["detail"]["reason"] == "unknown_email" and entries[2]["detail"]["reason"] == "wrong_password"
    assert "wrong-password-xyz" not in r.text and "secret-guess-123" not in r.text and "supersecret1" not in r.text
    assert c.get("/api/v1/admin/audit", params={"q": "nobody@"}, headers=admin).json()["entries"][0]["actor_email"] == "nobody@example.com"
    assert c.get("/api/v1/admin/stats", headers=admin).json()["failed_logins_today"] == 2


def test_audit_pagination(make_client):
    c, app, user, admin = setup(make_client)
    for i in range(60):
        app.state.repo.audit("test.event", {"email": f"x{i}@example.com"})
    first = c.get("/api/v1/admin/audit", params={"action": "test."}, headers=admin).json()["entries"]
    second = c.get("/api/v1/admin/audit", params={"action": "test.", "before": first[-1]["id"]}, headers=admin).json()["entries"]
    assert len(first) == 50 and len(second) == 10 and first[-1]["id"] > second[0]["id"]


def test_failed_mission_shows_in_error_log_and_admin_can_view_and_cancel(make_client):
    def boom(_):
        raise ProviderError("LLM provider returned HTTP 503")
    c, app, user, admin = setup(make_client, FakeLLM({"bs_plan": boom}))
    mid = c.post("/api/v1/missions", json={"type": "business_starter", "input": {"description": "Saya ingin jualan kopi", "capital": 1000000}}, headers=user).json()["id"]
    c.post(f"/api/v1/missions/{mid}/run", headers=user)
    errs = c.get("/api/v1/admin/errors", headers=admin).json()["errors"]
    assert errs and errs[0]["mission_id"] == mid and "503" in errs[0]["message"] and errs[0]["user_email"] == "user@example.com"
    lst = c.get("/api/v1/admin/missions", params={"status": "failed"}, headers=admin).json()
    assert lst["total"] == 1 and lst["missions"][0]["owner_email"] == "user@example.com"
    d = c.get(f"/api/v1/admin/missions/{mid}", headers=admin).json()
    assert d["mission"]["status"] == "failed" and d["events"]
    mid2 = c.post("/api/v1/missions", json={"type": "smart_purchase", "input": {"url": "https://example.com/y"}}, headers=user).json()["id"]
    assert c.post(f"/api/v1/admin/missions/{mid2}/cancel", headers=admin).status_code == 200
    assert c.get(f"/api/v1/missions/{mid2}", headers=user).json()["status"] == "cancelled"
    assert c.post(f"/api/v1/admin/missions/{mid}/cancel", headers=admin).status_code == 409      # failed cannot be cancelled


def test_cli_set_admin(tmp_path):
    from ventra_api.db import SqliteRepo
    db = str(tmp_path / "v.db")
    repo = SqliteRepo(db); repo.create_user("ops@example.com", None)
    env = {**os.environ, "DB_PATH": db, "PYTHONPATH": os.path.join(os.path.dirname(__file__), "..", "src")}
    run = lambda *a: subprocess.run([sys.executable, "-m", "ventra_api", *a], env=env, capture_output=True, text=True, cwd=str(tmp_path)).stdout
    assert "ADMIN" in run("set-admin", "OPS@example.com")
    assert dict(SqliteRepo(db).get_user_by_email("ops@example.com"))["role"] == "admin"
    assert "tidak ditemukan" in run("set-admin", "ghost@example.com")
    assert "user biasa" in run("remove-admin", "ops@example.com")
    assert SqliteRepo(db).list_audit(action="admin.role")[0]["actor_email"] == "terminal"
