import sqlite3

from conftest import FakeLLM, FakeSearch, verify_link_token
from ventra_api.db import SqliteRepo


def test_new_user_needs_onboarding_then_done(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    r = c.post("/api/v1/auth/register", json={"email": "baru@example.com", "password": "supersecret1"})
    assert r.json()["user"]["onboarded"] is False and r.json()["user"]["email_verified"] is False
    h = {"X-VENTRA": "1"}
    assert c.post("/api/v1/account/onboarding", json={"goal": "smart"}, headers=h).status_code == 403   # verify first
    assert c.post("/api/v1/auth/verify", json={"token": verify_link_token(c, "baru@example.com")}).status_code == 200
    assert c.post("/api/v1/account/onboarding", json={"goal": "nope"}, headers=h).status_code == 422
    r = c.post("/api/v1/account/onboarding", json={"goal": "smart"}, headers=h)
    assert r.status_code == 200 and r.json()["user"]["onboarded"] is True and r.json()["user"]["goal"] == "smart"
    c.post("/api/v1/auth/logout", headers=h)
    r = c.post("/api/v1/auth/login", json={"email": "baru@example.com", "password": "supersecret1"})
    assert r.json()["user"]["onboarded"] is True          # returning user goes straight home


def test_onboarding_requires_login_and_csrf_header(make_client):
    c, _ = make_client(FakeLLM(), FakeSearch())
    assert c.post("/api/v1/account/onboarding", json={}).status_code == 401
    c.post("/api/v1/auth/guest")
    assert c.post("/api/v1/account/onboarding", json={}).status_code == 403
    assert c.post("/api/v1/account/onboarding", json={}, headers={"X-VENTRA": "1"}).json()["user"]["onboarded"] is True


def test_old_database_is_migrated_and_old_users_count_as_onboarded(tmp_path):
    path = str(tmp_path / "old.db")
    db = sqlite3.connect(path)
    db.execute("create table users(id text primary key, email text unique not null, pw_hash text, plan text not null default 'free', is_guest int not null default 0, created_at text not null)")
    db.execute("insert into users values('usr_old','lama@example.com',null,'free',0,'2026-01-01T00:00:00+00:00')")
    db.commit(); db.close()
    repo = SqliteRepo(path)
    assert dict(repo.get_user("usr_old"))["onboarded_at"] == "2026-01-01T00:00:00+00:00"
    assert dict(repo.get_user(repo.create_user("baru@example.com", None)))["onboarded_at"] is None
    assert dict(repo.get_user("usr_old"))["email_verified"] == 1          # existing accounts are not locked out
