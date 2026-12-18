"""SQLite persistence (stdlib). Real, durable storage for local/self-hosted use.
For production on Supabase/PostgreSQL, implement the same methods against Postgres (see supabase/migrations)."""
import json
import sqlite3
import threading
import uuid
from datetime import datetime, timedelta, timezone

from .mission_state import S

SCHEMA = """
create table if not exists users(id text primary key, email text unique not null, pw_hash text, plan text not null default 'free',
  is_guest int not null default 0, created_at text not null, onboarded_at text, goal text, name text,
  email_verified int not null default 1, verify_hash text, verify_expires text, verify_sent_at text,
  role text not null default 'user', last_login_at text, created_ip text, last_ip text,
  reset_hash text, reset_expires text, reset_sent_at text);
create table if not exists sessions(token_hash text primary key, user_id text not null, expires_at text not null);
create table if not exists missions(id text primary key, owner text not null, type text not null, status text not null,
  input text not null, failure_reason text, question text, created_at text not null, updated_at text not null, started_at text);
create table if not exists events(id integer primary key autoincrement, mission_id text not null, type text not null, at text not null, payload text not null);
create table if not exists evidence(mission_id text not null, id text not null, data text not null, primary key(mission_id,id));
create table if not exists reports(mission_id text primary key, content text not null, validation text not null, created_at text not null);
create table if not exists audit_log(id integer primary key autoincrement, at text not null, actor_id text, actor_email text,
  action text not null, target_id text, target_email text, detail text, ip text);
create index if not exists audit_at on audit_log(id desc);
create table if not exists error_log(id integer primary key autoincrement, at text not null, source text not null, mission_id text,
  user_id text, message text not null);
create table if not exists ip_blocks(ip text primary key, reason text, created_at text not null, created_by text);
create table if not exists uploads(id text primary key, owner text not null, path text not null, mime text not null, bytes int not null,
  sha256 text not null, created_at text not null, expires_at text not null);
"""


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(d: datetime) -> str:
    return d.isoformat()


class SqliteRepo:
    def __init__(self, path: str = ":memory:"):
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        with self.lock:
            self.db.executescript(SCHEMA)
            cols = {r[1] for r in self.db.execute("pragma table_info(users)")}
            if "onboarded_at" not in cols:      # migrate older databases: existing accounts count as already onboarded
                self.db.execute("alter table users add column onboarded_at text")
                self.db.execute("update users set onboarded_at = created_at")
            if "goal" not in cols:
                self.db.execute("alter table users add column goal text")
            if "name" not in cols:
                self.db.execute("alter table users add column name text")
            if "email_verified" not in cols:    # accounts that existed before email verification count as verified
                self.db.execute("alter table users add column email_verified int not null default 1")
            if "role" not in cols:
                self.db.execute("alter table users add column role text not null default 'user'")
            if "last_login_at" not in cols:
                self.db.execute("alter table users add column last_login_at text")
            for col in ("created_ip", "last_ip", "reset_hash", "reset_expires", "reset_sent_at"):
                if col not in cols:
                    self.db.execute(f"alter table users add column {col} text")
            if "verify_hash" not in cols:
                self.db.execute("alter table users add column verify_hash text")
                self.db.execute("alter table users add column verify_expires text")
                self.db.execute("alter table users add column verify_sent_at text")
            self.db.commit()

    def _q(self, sql, args=(), one=False, commit=False):
        with self.lock:
            cur = self.db.execute(sql, args)
            if commit:
                self.db.commit()
            return (cur.fetchone() if one else cur.fetchall()) if sql.lstrip().lower().startswith("select") else cur

    # users / sessions
    def create_user(self, email, pw_hash, is_guest=False, name=None, verified=True, ip=None):
        uid = f"usr_{uuid.uuid4().hex[:12]}"
        self._q("insert into users(id, email, pw_hash, plan, is_guest, created_at, name, email_verified, created_ip, last_ip) values(?,?,?,?,?,?,?,?,?,?)",
                (uid, email, pw_hash, "free", int(is_guest), iso(now()), name, int(verified), ip, ip), commit=True)
        return uid

    # password reset (hash of a single-use token, short expiry)
    def set_reset_token(self, uid, token_hash, minutes):
        t = now()
        self._q("update users set reset_hash=?, reset_expires=?, reset_sent_at=? where id=?", (token_hash, iso(t + timedelta(minutes=minutes)), iso(t), uid), commit=True)

    def get_user_by_reset_hash(self, token_hash):
        return self._q("select * from users where reset_hash=?", (token_hash,), one=True)

    def set_password(self, uid, pw_hash):
        """New password: clears the reset token (single use) and signs the account out everywhere."""
        with self.lock:
            self.db.execute("update users set pw_hash=?, reset_hash=null, reset_expires=null, email_verified=1, verify_hash=null where id=?", (pw_hash, uid))
            self.db.execute("delete from sessions where user_id=?", (uid,))
            self.db.commit()

    # guests / IPs
    def guest_count_by_ip(self, ip, days):
        return self._q("select count(*) from users where is_guest=1 and created_ip=? and created_at>=?", (ip, iso(now() - timedelta(days=days))), one=True)[0]

    def count_guest_missions(self, uid):
        """Missions a guest has really used: started and not failed (a failure caused by us does not cost the free try)."""
        return self._q("select count(*) from missions where owner=? and started_at is not null and status!='failed'", (uid,), one=True)[0]

    def set_last_ip(self, uid, ip):
        self._q("update users set last_ip=? where id=?", (ip, uid), commit=True)

    def ip_blocked(self, ip):
        return bool(ip) and self._q("select 1 from ip_blocks where ip=?", (ip,), one=True) is not None

    def list_ip_blocks(self):
        return [dict(r) for r in self._q("select * from ip_blocks order by created_at desc")]

    def add_ip_block(self, ip, reason, by):
        self._q("insert or replace into ip_blocks(ip, reason, created_at, created_by) values(?,?,?,?)", (ip, reason, iso(now()), by), commit=True)

    def remove_ip_block(self, ip):
        return self._q("delete from ip_blocks where ip=?", (ip,), commit=True).rowcount

    def guest_ips(self, limit=50):
        return [dict(r) for r in self._q("""select created_ip as ip, count(*) as guests, max(created_at) as last_at,
            (select count(*) from missions m join users g on g.id=m.owner where g.is_guest=1 and g.created_ip=u.created_ip) as missions,
            exists(select 1 from ip_blocks b where b.ip=u.created_ip) as blocked
            from users u where is_guest=1 and created_ip is not null group by created_ip order by last_at desc limit ?""", (limit,))]

    def guest_ids(self, older_days=None, ip=None, without_missions=False):
        w, a = ["is_guest=1"], []
        if older_days is not None:
            w.append("created_at<?"); a.append(iso(now() - timedelta(days=older_days)))
        if ip:
            w.append("created_ip=?"); a.append(ip)
        if without_missions:
            w.append("not exists(select 1 from missions m where m.owner=users.id)")
        return [r[0] for r in self._q("select id from users where " + " and ".join(w), a)]

    def reset_mission_for_retry(self, mid):
        """failed -> draft-like restart: keeps input, clears the failure, keeps started_at (no extra quota)."""
        cur = self._q("update missions set status='planning', failure_reason=null, question=null, updated_at=? where id=? and status='failed'", (iso(now()), mid), commit=True)
        if cur.rowcount:
            self.add_event(mid, "mission_retry", {})
        return bool(cur.rowcount)

    # email verification (only a hash of the token is stored)
    def set_verify_token(self, uid, token_hash, hours):
        t = now()
        self._q("update users set verify_hash=?, verify_expires=?, verify_sent_at=? where id=?",
                (token_hash, iso(t + timedelta(hours=hours)), iso(t), uid), commit=True)

    def get_user_by_verify_hash(self, token_hash):
        return self._q("select * from users where verify_hash=?", (token_hash,), one=True)

    def touch_login(self, uid):
        self._q("update users set last_login_at=? where id=?", (iso(now()), uid), commit=True)

    def set_name(self, uid, name):
        return self._q("update users set name=? where id=?", (name, uid), commit=True).rowcount

    def set_role(self, email, role):
        return self._q("update users set role=? where email=? and is_guest=0", (role, email), commit=True).rowcount

    def set_plan_by_id(self, uid, plan):
        return self._q("update users set plan=? where id=?", (plan, uid), commit=True).rowcount

    def revoke_sessions(self, uid):
        return self._q("delete from sessions where user_id=?", (uid,), commit=True).rowcount

    def delete_user(self, uid) -> list:
        """Removes the account completely: missions, reports, uploads (returns file paths), sessions, user row."""
        paths = self.delete_user_data(uid)
        with self.lock:
            self.db.execute("delete from sessions where user_id=?", (uid,))
            self.db.execute("delete from users where id=?", (uid,))
            self.db.commit()
        return paths

    # ---- logs (append-only; nothing in the app deletes them) ----
    def audit(self, action, actor=None, target=None, detail=None, ip=None):
        a, t = actor or {}, target or {}
        self._q("insert into audit_log(at, actor_id, actor_email, action, target_id, target_email, detail, ip) values(?,?,?,?,?,?,?,?)",
                (iso(now()), a.get("id"), a.get("email"), action, t.get("id"), t.get("email"), json.dumps(detail) if detail else None, ip), commit=True)

    def list_audit(self, action=None, q=None, user_id=None, before=None, limit=50):
        w, args = [], []
        if action:
            w.append("action like ?"); args.append(action + "%")
        if q:
            w.append("(actor_email like ? or target_email like ? or ip like ?)"); args += [f"%{q}%", f"%{q}%", f"%{q}%"]
        if user_id:
            w.append("(actor_id=? or target_id=?)"); args += [user_id, user_id]
        if before:
            w.append("id<?"); args.append(int(before))
        sql = "select * from audit_log" + (" where " + " and ".join(w) if w else "") + " order by id desc limit ?"
        out = []
        for r in self._q(sql, (*args, limit)):
            d = dict(r); d["detail"] = json.loads(d["detail"]) if d["detail"] else None; out.append(d)
        return out

    def log_error(self, source, message, mission_id=None, user_id=None):
        self._q("insert into error_log(at, source, mission_id, user_id, message) values(?,?,?,?,?)",
                (iso(now()), source, mission_id, user_id, str(message)[:500]), commit=True)

    def list_errors(self, before=None, limit=50):
        w = " where id<?" if before else ""
        rows = self._q("select e.*, u.email as user_email from error_log e left join users u on u.id=e.user_id" + w.replace("id<", "e.id<") +
                       " order by e.id desc limit ?", ((int(before), limit) if before else (limit,)))
        return [dict(r) for r in rows]

    # ---- admin queries ----
    def admin_users(self, q=None, offset=0, limit=25, kind=None):
        conds, args = [], []
        if q:
            conds.append("(u.email like ? or u.name like ? or u.created_ip like ? or u.last_ip like ?)"); args += [f"%{q}%"] * 4
        conds += {"verified": ["u.is_guest=0 and u.email_verified=1"], "unverified": ["u.email_verified=0"], "guest": ["u.is_guest=1"],
                  "admin": ["u.role='admin'"], "pro": ["u.plan='pro' and u.is_guest=0"], "team": ["u.plan='team' and u.is_guest=0"]}.get(kind or "", [])
        w = (" where " + " and ".join(conds)) if conds else ""
        total = self._q("select count(*) n from users u" + w, args, one=True)["n"]
        rows = self._q("select u.*, (select count(*) from missions m where m.owner=u.id) as missions from users u" + w +
                       " order by u.created_at desc limit ? offset ?", (*args, limit, offset))
        return total, [dict(r) for r in rows]

    def admin_missions(self, status=None, q=None, offset=0, limit=25):
        w, args = [], []
        if status:
            w.append("m.status=?"); args.append(status)
        if q:
            w.append("(u.email like ? or m.input like ? or m.id like ?)"); args += [f"%{q}%"] * 3
        where = (" where " + " and ".join(w)) if w else ""
        total = self._q("select count(*) n from missions m left join users u on u.id=m.owner" + where, args, one=True)["n"]
        rows = self._q("select m.*, u.email as owner_email from missions m left join users u on u.id=m.owner" + where +
                       " order by m.created_at desc limit ? offset ?", (*args, limit, offset))
        out = []
        for r in rows:
            d = self._m(r); d["owner_email"] = r["owner_email"]; out.append(d)
        return total, out

    def admin_stats(self):
        t = now()
        month, day = iso(t.replace(day=1, hour=0, minute=0, second=0, microsecond=0)), iso(t.replace(hour=0, minute=0, second=0, microsecond=0))
        one = lambda sql, *a: self._q(sql, a, one=True)[0]
        return {
            "users": one("select count(*) from users where is_guest=0"), "guests": one("select count(*) from users where is_guest=1"),
            "unverified": one("select count(*) from users where email_verified=0"), "admins": one("select count(*) from users where role='admin'"),
            "new_users_today": one("select count(*) from users where created_at>=? and is_guest=0", day),
            "missions": one("select count(*) from missions"), "missions_today": one("select count(*) from missions where created_at>=?", day),
            "missions_month": one("select count(*) from missions where started_at>=?", month),
            "by_status": {r[0]: r[1] for r in self._q("select status, count(*) from missions group by status")},
            "plans": {r[0]: r[1] for r in self._q("select plan, count(*) from users where is_guest=0 group by plan")},
            "errors_today": one("select count(*) from error_log where at>=?", day),
            "guests_today": one("select count(*) from users where is_guest=1 and created_at>=?", day),
            "blocked_ips": one("select count(*) from ip_blocks"),
            "logins_today": one("select count(*) from audit_log where action='auth.login' and at>=?", day),
            "failed_logins_today": one("select count(*) from audit_log where action='auth.login_failed' and at>=?", day),
        }

    def mark_verified(self, uid):
        self._q("update users set email_verified=1, verify_hash=null, verify_expires=null where id=?", (uid,), commit=True)

    def get_user_by_email(self, email):
        return self._q("select * from users where email=?", (email,), one=True)

    def get_user(self, uid):
        return self._q("select * from users where id=?", (uid,), one=True)

    def complete_onboarding(self, uid, goal):
        self._q("update users set onboarded_at = coalesce(onboarded_at, ?), goal = ? where id = ?", (iso(now()), goal, uid), commit=True)

    def set_plan(self, email, plan):
        return self._q("update users set plan=? where email=?", (plan, email), commit=True).rowcount

    def create_session(self, uid, token_hash, days):
        self._q("insert into sessions values(?,?,?)", (token_hash, uid, iso(now() + timedelta(days=days))), commit=True)

    def get_user_by_token(self, token_hash):
        r = self._q("select user_id, expires_at from sessions where token_hash=?", (token_hash,), one=True)
        if not r or r["expires_at"] < iso(now()):
            return None
        return self.get_user(r["user_id"])

    def delete_session(self, token_hash):
        self._q("delete from sessions where token_hash=?", (token_hash,), commit=True)

    # missions
    def create_mission(self, owner, mtype, input_):
        mid = f"mis_{uuid.uuid4().hex[:12]}"
        t = iso(now())
        self._q("insert into missions(id,owner,type,status,input,created_at,updated_at) values(?,?,?,?,?,?,?)",
                (mid, owner, mtype, S.DRAFT.value, json.dumps(input_), t, t), commit=True)
        self.add_event(mid, "mission_created", {"type": mtype})
        return self.get_mission(owner, mid)

    def _m(self, r):
        if not r:
            return None
        d = dict(r)
        d["input"] = json.loads(d["input"])
        d["question"] = json.loads(d["question"]) if d.get("question") else None
        return d

    def get_mission(self, owner, mid):
        return self._m(self._q("select * from missions where id=? and owner=?", (mid, owner), one=True))

    def get_mission_any(self, mid):
        return self._m(self._q("select * from missions where id=?", (mid,), one=True))

    def list_missions(self, owner, limit=50):
        return [self._m(r) for r in self._q("select * from missions where owner=? order by created_at desc limit ?", (owner, limit))]

    def update_input(self, mid, input_):
        self._q("update missions set input=?, updated_at=? where id=?", (json.dumps(input_), iso(now()), mid), commit=True)

    def try_set_status(self, mid, from_states, to: S, reason=None, question=None):
        """Atomic compare-and-set; returns True if the transition was applied."""
        ph = ",".join("?" * len(from_states))
        cur = self._q(f"update missions set status=?, failure_reason=?, question=?, updated_at=? where id=? and status in ({ph})",
                      (to.value, reason, json.dumps(question) if question else None, iso(now()), mid, *[s.value for s in from_states]),
                      commit=True)
        if cur.rowcount:
            self.add_event(mid, f"status_{to.value}", {"reason": reason})
        return bool(cur.rowcount)

    def mark_started(self, mid):
        self._q("update missions set started_at=coalesce(started_at,?) where id=?", (iso(now()), mid), commit=True)

    def count_started_this_month(self, owner):
        n = now()
        start = iso(n.replace(day=1, hour=0, minute=0, second=0, microsecond=0))
        return self._q("select count(*) c from missions where owner=? and started_at>=?", (owner, start), one=True)["c"]

    # events / evidence / reports
    def add_event(self, mid, etype, payload=None):
        self._q("insert into events(mission_id,type,at,payload) values(?,?,?,?)", (mid, etype, iso(now()), json.dumps(payload or {})), commit=True)

    def list_events(self, mid, after=0):
        return [{"id": r["id"], "type": r["type"], "at": r["at"], "payload": json.loads(r["payload"])}
                for r in self._q("select * from events where mission_id=? and id>? order by id", (mid, after))]

    def add_evidence(self, mid, eid, data):
        self._q("insert or replace into evidence values(?,?,?)", (mid, eid, json.dumps(data)), commit=True)

    def clear_evidence(self, mid):
        self._q("delete from evidence where mission_id=?", (mid,), commit=True)

    def list_evidence(self, mid):
        return [json.loads(r["data"]) for r in self._q("select data from evidence where mission_id=? order by rowid", (mid,))]

    def save_report(self, mid, content, validation):
        self._q("insert or replace into reports values(?,?,?,?)", (mid, json.dumps(content), json.dumps(validation), iso(now())), commit=True)

    def get_report(self, mid):
        r = self._q("select * from reports where mission_id=?", (mid,), one=True)
        return {"report": json.loads(r["content"]), "validation": json.loads(r["validation"])} if r else None

    # uploads
    def add_upload(self, owner, path, mime, nbytes, sha, retention_days):
        uid = f"upl_{uuid.uuid4().hex[:12]}"
        n = now()
        self._q("insert into uploads values(?,?,?,?,?,?,?,?)",
                (uid, owner, path, mime, nbytes, sha, iso(n), iso(n + timedelta(days=retention_days))), commit=True)
        return uid

    def get_upload(self, owner, uid):
        return self._q("select * from uploads where id=? and owner=?", (uid, owner), one=True)

    def delete_user_data(self, owner) -> list:
        """Deletes missions, events, evidence, reports, uploads rows. Returns upload file paths to remove from disk."""
        paths = [r["path"] for r in self._q("select path from uploads where owner=?", (owner,))]
        mids = [r["id"] for r in self._q("select id from missions where owner=?", (owner,))]
        with self.lock:
            for mid in mids:
                for t, c in (("events", "mission_id"), ("evidence", "mission_id"), ("reports", "mission_id")):
                    self.db.execute(f"delete from {t} where {c}=?", (mid,))
            self.db.execute("delete from missions where owner=?", (owner,))
            self.db.execute("delete from uploads where owner=?", (owner,))
            self.db.commit()
        return paths

    def expired_uploads(self):
        return [dict(r) for r in self._q("select * from uploads where expires_at<?", (iso(now()),))]

    def delete_upload_row(self, uid):
        self._q("delete from uploads where id=?", (uid,), commit=True)
