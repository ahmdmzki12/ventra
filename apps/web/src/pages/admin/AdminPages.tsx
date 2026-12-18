/**
 * Admin panel (port of the old app.js admin pages). Only accounts with role=admin see it; the server checks every call too.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, asFailure, type ApiFailure } from "../../api/client";
import type { Mission, MissionEvent, Report } from "../../api/types";
import { useSession } from "../../app/session";
import { Icon, type IconName } from "../../components/Icon";
import { Chip, ErrBox, Header, Loading, Page, useTitle } from "../../components/ui";
import { missionTitle } from "../../features/missions";
import { ReportView } from "../../features/report";
import { cx, when } from "../../lib/format";
import { PLAN_NAME, STATUS } from "../../lib/labels";
import { toast } from "../../lib/toast";

// ---------------- labels ----------------
const ACT: Record<string, [string, string]> = {
  "auth.register": ["Daftar akun", ""],
  "auth.login": ["Masuk", ""],
  "auth.login_failed": ["Gagal masuk", "warn"],
  "auth.login_blocked": ["Diblokir: terlalu banyak percobaan", "bad"],
  "mission.action_approved": ["Menyetujui usulan agen", "ok"],
  "mission.action_rejected": ["Menolak usulan agen", ""],
  "mission.action_failed": ["Usulan agen gagal dijalankan", "warn"],
  "auth.logout": ["Keluar", ""],
  "auth.guest": ["Masuk sebagai tamu", ""],
  "auth.verified": ["Verifikasi email", "ok"],
  "auth.verify_resent": ["Minta kirim ulang verifikasi", ""],
  "mission.create": ["Membuat misi", "info"],
  "mission.run": ["Menjalankan misi", "info"],
  "mission.cancel": ["Membatalkan misi", ""],
  "account.data_deleted": ["Menghapus semua datanya", "warn"],
  "admin.user_deleted": ["Admin menghapus akun", "bad"],
  "admin.plan_changed": ["Admin mengubah paket", "info"],
  "admin.user_verified": ["Admin memverifikasi manual", "info"],
  "admin.verify_resent": ["Admin mengirim ulang verifikasi", "info"],
  "admin.sessions_revoked": ["Admin mengeluarkan dari semua sesi", "warn"],
  "admin.mission_cancelled": ["Admin membatalkan misi", "warn"],
  "admin.role_granted": ["Dijadikan admin", "warn"],
  "admin.role_revoked": ["Peran admin dicabut", "warn"],
  "email.failed": ["Email gagal terkirim", "bad"],
  "auth.reset_requested": ["Minta atur ulang sandi", ""],
  "auth.password_reset": ["Mengganti kata sandi (link)", "info"],
  "auth.guest_refused": ["Tamu ditolak: sudah ada dari IP ini", "warn"],
  "mission.retry": ["Menjalankan ulang misi", "info"],
  "admin.reset_sent": ["Admin mengirim link atur ulang sandi", "info"],
  "admin.ip_blocked": ["Admin memblokir IP", "bad"],
  "admin.ip_unblocked": ["Admin membuka blokir IP", "info"],
  "admin.guests_deleted": ["Admin membersihkan akun tamu", "warn"],
  "admin.test_email": ["Admin mengirim email tes", ""],
  "admin.mission_retried": ["Admin menjalankan ulang misi", "info"],
  "account.name_changed": ["Mengubah nama", ""],
  "account.password_changed": ["Mengganti kata sandi", "info"],
  "account.deleted": ["Menghapus akunnya sendiri", "bad"],
};
const REASON: Record<string, string> = {
  unknown_email: "email tidak terdaftar",
  wrong_password: "kata sandi salah",
  auth: "login SMTP ditolak",
  connection: "server email tak terjangkau",
  tls: "TLS gagal",
  recipient: "alamat ditolak",
  sender: "pengirim ditolak",
  smtp: "galat SMTP",
  not_configured: "SMTP belum diatur",
};
const ERRSRC: Record<string, string> = {
  email: "Email",
  provider: "Layanan AI / pencarian",
  fetch: "Ambil halaman",
  budget: "Batas riset",
  validation: "Validasi laporan",
  internal: "Internal",
  server: "Server",
};
// [route, icon, sidebar label, short label (tab bar), shown in phone tab bar, page title, page subtitle]
type NavRow = [string, IconName, string, string, boolean, string, string];
export const ADMIN_NAV: NavRow[] = [
  ["", "grid", "Ringkasan", "Ikhtisar", true, "Ringkasan", "Kondisi Ventra hari ini: pengguna, misi, dan error."],
  ["users", "user", "Pengguna", "User", true, "Pengguna", "Cari, saring, verifikasi, ubah paket, atau hapus akun."],
  ["missions", "brief", "Misi", "Misi", true, "Misi", "Pantau semua misi; batalkan atau jalankan ulang yang gagal."],
  ["logs", "list", "Log aktivitas", "Log", false, "Log aktivitas", "Siapa melakukan apa, kapan, dan dari IP mana."],
  ["errors", "alert", "Log error", "Error", false, "Log error", "Kegagalan layanan AI, pencarian, dan email."],
  ["security", "ban", "Keamanan & tamu", "Aman", true, "Keamanan & tamu", "Blokir IP, pantau akun tamu per jaringan, dan bersihkan tamu lama."],
  ["system", "server", "Sistem & email", "Sistem", true, "Sistem & email", "Status layanan AI, pencarian, email (SMTP), dan batas pemakaian."],
];
const typeName = (t: string) => (t === "smart_purchase" ? "Beli dengan cerdas" : "Business Starter");
const planName = (p: string) => PLAN_NAME[p] ?? p.toUpperCase();

// ---------------- API shapes ----------------
interface AdminUser {
  id: string;
  email: string | null;
  name: string | null;
  is_guest: boolean;
  plan: string;
  role: string;
  email_verified: boolean;
  created_at: string;
  last_login_at: string | null;
  onboarded: boolean;
  goal: string | null;
  missions: number | null;
  created_ip: string | null;
  last_ip: string | null;
  has_password: boolean;
}
interface AuditEntry {
  id: number;
  at: string;
  action: string;
  actor_id: string | null;
  actor_email: string | null;
  target_id: string | null;
  target_email: string | null;
  detail: Record<string, any> | null;
  ip: string | null;
}
interface ErrorEntry {
  id: number;
  at: string;
  source: string;
  mission_id: string | null;
  user_id: string | null;
  user_email: string | null;
  message: string;
}
type AdminMission = Mission & { owner: string; owner_email: string | null };

// ---------------- small helpers ----------------
/** Loads data for a page; keeps the previous data while reloading (no flicker on filter changes). */
function useLoad<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; err?: ApiFailure }>({});
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fn().then(
      (data) => live && setState({ data }),
      (e) => live && setState({ err: asFailure(e) }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}

function Loaded<T>({ s, children }: { s: { data?: T; err?: ApiFailure }; children: (d: T) => ReactNode }) {
  if (s.err) return <ErrBox e={s.err} />;
  if (s.data === undefined) return <Loading />;
  return <>{children(s.data)}</>;
}

/** Runs an admin action from a button: busy state, toast, then reload. */
function useAct() {
  const [busy, setBusy] = useState<string | null>(null);
  async function run(key: string, fn: () => Promise<unknown>, ok: string | null, after?: () => void) {
    setBusy(key);
    try {
      await fn();
      if (ok) toast(ok);
      after?.();
    } catch (e) {
      toast(asFailure(e).message, 5000);
    } finally {
      setBusy(null);
    }
  }
  return { busy, run };
}

function AdminPage({ tab, children }: { tab: string; children: ReactNode }) {
  const nav = ADMIN_NAV.find((n) => n[0] === tab) ?? ADMIN_NAV[0]!;
  useTitle("Admin · " + nav[5]);
  return (
    <Page>
      <Header eyebrow="Admin" title={nav[5]} sub={nav[6]} />
      <nav className="atabs" aria-label="Bagian admin">
        {ADMIN_NAV.map(([k, , t]) => (
          <Link key={k} className={cx("tap", k === tab && "on")} to={"/admin" + (k ? "/" + k : "")} aria-current={k === tab ? "page" : undefined}>
            {t}
          </Link>
        ))}
      </nav>
      {children}
    </Page>
  );
}

const StatCard = ({ n, label, cls }: { n: number; label: string; cls?: string }) => (
  <div className={cx("glass card sm astat", cls)}>
    <div className="astat-n">{String(n ?? 0)}</div>
    <div className="sub">{label}</div>
  </div>
);

function Pager({ total, offset, limit, go }: { total: number; offset: number; limit: number; go: (o: number) => void }) {
  if (total <= limit) return null;
  return (
    <div className="row sb apager">
      <span className="sub">
        {offset + 1}–{Math.min(total, offset + limit)} dari {total}
      </span>
      <div className="row">
        <button className="btn ghost sm press" disabled={offset === 0} onClick={() => go(Math.max(0, offset - limit))}>
          Sebelumnya
        </button>
        <button className="btn ghost sm press" disabled={offset + limit >= total} onClick={() => go(offset + limit)}>
          Berikutnya
        </button>
      </div>
    </div>
  );
}

function SearchBox({ placeholder, value, onSearch }: { placeholder: string; value: string; onSearch: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  useEffect(() => {
    if (v.trim() === value) return;
    const t = setTimeout(() => onSearch(v.trim()), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v]);
  return <input type="text" className="asearch" placeholder={placeholder} aria-label={placeholder} value={v} onChange={(e) => setV(e.target.value)} />;
}

function detailText(d: Record<string, any> | null): string {
  if (!d) return "";
  const out: string[] = [];
  if (d.method) out.push("via " + (d.method === "email" ? "email" : String(d.method)[0]!.toUpperCase() + String(d.method).slice(1)));
  if (d.reason) out.push(REASON[d.reason] ?? String(d.reason));
  if (d.old && d.new) out.push(String(d.old).toUpperCase() + " → " + String(d.new).toUpperCase());
  if (d.type) out.push(typeName(d.type));
  if (d.missions_deleted != null) out.push(d.missions_deleted + " misi ikut terhapus");
  if (d.sessions != null) out.push(d.sessions + " sesi diakhiri");
  if (d.kind) out.push(String(d.kind));
  if (d.ip_address) out.push("IP " + d.ip_address);
  if (d.count != null) out.push(d.count + " akun");
  if (d.ok === false) out.push("gagal");
  else if (d.ok === true) out.push("terkirim");
  return out.join(" · ");
}

const Who = ({ email, id }: { email: string | null; id: string | null }) =>
  email ? id ? <Link to={"/admin/user/" + id}>{email}</Link> : <>{email}</> : <span className="sub">—</span>;

function AuditRow({ e, compact }: { e: AuditEntry; compact?: boolean }) {
  const [label, cls] = ACT[e.action] ?? [e.action, ""];
  const det = detailText(e.detail);
  const mission = e.detail?.mission as string | undefined;
  return (
    <div className={cx("alog", compact && "compact")}>
      <div className="alog-main">
        <Chip cls={cls}>{label}</Chip>
        <span className="alog-who">
          <Who email={e.actor_email} id={e.actor_id} />
        </span>
        {e.target_email && e.target_email !== e.actor_email && (
          <span className="sub">
            → <Who email={e.target_email} id={e.target_id} />
          </span>
        )}
      </div>
      <div className="alog-meta sub">
        {when(e.at)}
        {det && " · " + det}
        {mission && (
          <>
            {" · "}
            <Link to={"/admin/mission/" + mission}>lihat misi</Link>
          </>
        )}
        {!compact && e.ip && " · IP " + e.ip}
      </div>
    </div>
  );
}

function ErrRow({ e, compact }: { e: ErrorEntry; compact?: boolean }) {
  return (
    <div className={cx("alog", compact && "compact")}>
      <div className="alog-main">
        <Chip cls="bad">{ERRSRC[e.source] ?? e.source}</Chip>
        <span>{e.message}</span>
      </div>
      <div className="alog-meta sub">
        {when(e.at)}
        {e.user_email && e.user_id && (
          <>
            {" · "}
            <Link to={"/admin/user/" + e.user_id}>{e.user_email}</Link>
          </>
        )}
        {e.mission_id && (
          <>
            {" · "}
            <Link to={"/admin/mission/" + e.mission_id}>lihat misi</Link>
          </>
        )}
      </div>
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const [l, c] = STATUS[status] ?? [status, ""];
  return <Chip cls={c}>{l}</Chip>;
}

function MissionRow({ m, sub }: { m: Mission; sub: string }) {
  return (
    <Link className="mrow tap" to={"/admin/mission/" + m.id}>
      <span>
        <div>{missionTitle(m)}</div>
        <div className="sub">{sub}</div>
      </span>
      <StatusChip status={m.status} />
    </Link>
  );
}

// ---------------- pages ----------------
export function AdminOverview() {
  const s = useLoad(
    () =>
      Promise.all([
        api<Record<string, any>>("/admin/stats"),
        api<{ entries: AuditEntry[] }>("/admin/audit"),
        api<{ errors: ErrorEntry[] }>("/admin/errors"),
      ]),
    [],
  );
  return (
    <AdminPage tab="">
      <Loaded s={s}>
        {([st, logs, errs]) => {
          const bs: Record<string, number> = st.by_status ?? {};
          return (
            <>
              <div className="agrid">
                <StatCard n={st.users} label="User terdaftar" />
                <StatCard n={st.new_users_today} label="User baru hari ini" />
                <StatCard n={st.unverified} label="Belum verifikasi email" cls={st.unverified ? "warn" : ""} />
                <StatCard n={st.missions_today} label="Misi dibuat hari ini" />
                <StatCard n={st.missions_month} label="Misi dijalankan bulan ini" />
                <StatCard n={st.logins_today} label="Login hari ini" />
                <StatCard n={st.failed_logins_today} label="Login gagal hari ini" cls={st.failed_logins_today ? "warn" : ""} />
                <StatCard n={st.errors_today} label="Error hari ini" cls={st.errors_today ? "bad" : ""} />
                <StatCard n={st.guests_today ?? 0} label="Tamu baru hari ini" />
                <StatCard n={st.blocked_ips ?? 0} label="IP diblokir" cls={st.blocked_ips ? "warn" : ""} />
              </div>
              <div className="aquick">
                {(
                  [
                    ["/admin/users?kind=unverified", "user", "User belum verifikasi"],
                    ["/admin/missions?status=failed", "refresh", "Misi gagal"],
                    ["/admin/security", "ban", "Blokir IP / tamu"],
                    ["/admin/system", "mail", "Tes email (SMTP)"],
                  ] as [string, IconName, string][]
                ).map(([to, ic, t]) => (
                  <Link key={to} className="glass aqk tap" to={to}>
                    <Icon name={ic} size={20} />
                    <span>{t}</span>
                    <Icon name="arrow" size={16} />
                  </Link>
                ))}
              </div>
              <div className="grid2">
                <div className="glass card sm stack sm">
                  <h3>Status misi</h3>
                  <div className="row">
                    {Object.keys(bs).length ? (
                      Object.entries(bs).map(([k, n]) => (
                        <Link key={k} to={"/admin/missions?status=" + k} className="tap">
                          <Chip cls={STATUS[k]?.[1]}>{(STATUS[k]?.[0] ?? k) + ": " + n}</Chip>
                        </Link>
                      ))
                    ) : (
                      <span className="sub">Belum ada misi.</span>
                    )}
                  </div>
                  <h3>Paket</h3>
                  <div className="row">
                    {Object.entries((st.plans ?? {}) as Record<string, number>).map(([k, n]) => (
                      <Chip key={k} cls="info">
                        {planName(k) + ": " + n}
                      </Chip>
                    ))}
                    <Chip>{"Tamu: " + st.guests}</Chip>
                    <Chip cls="warn">{"Admin: " + st.admins}</Chip>
                  </div>
                </div>
                <div className="glass card sm stack sm">
                  <div className="row sb">
                    <h3>Error terbaru</h3>
                    <Link to="/admin/errors">Semua</Link>
                  </div>
                  {errs.errors.length ? errs.errors.slice(0, 4).map((e) => <ErrRow key={e.id} e={e} compact />) : <p className="sub">Tidak ada error. 🎉</p>}
                </div>
              </div>
              <div className="glass card sm">
                <div className="row sb">
                  <h3>Aktivitas terbaru</h3>
                  <Link to="/admin/logs">Semua</Link>
                </div>
                {logs.entries.slice(0, 10).map((e) => (
                  <AuditRow key={e.id} e={e} compact />
                ))}
              </div>
            </>
          );
        }}
      </Loaded>
    </AdminPage>
  );
}

const USER_KINDS: [string, string][] = [
  ["", "Semua"],
  ["verified", "Terverifikasi"],
  ["unverified", "Belum verifikasi"],
  ["guest", "Tamu"],
  ["pro", "PRO"],
  ["team", "TIM"],
  ["admin", "Admin"],
];

const userChip = (u: AdminUser) =>
  u.is_guest ? <Chip>Tamu</Chip> : u.email_verified ? <Chip cls="ok">Terverifikasi</Chip> : <Chip cls="warn">Belum verifikasi</Chip>;

export function AdminUsers() {
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const kind = sp.get("kind") ?? "";
  const offset = Math.max(0, Number(sp.get("offset")) || 0);
  const go = (nq: string, no: number, nk = kind) => setSp(new URLSearchParams({ q: nq, offset: String(no), kind: nk }));
  const s = useLoad(
    () => api<{ total: number; users: AdminUser[] }>("/admin/users?" + new URLSearchParams({ q, offset: String(offset), limit: "25", kind })),
    [q, offset, kind],
  );
  return (
    <AdminPage tab="users">
      <Loaded s={s}>
        {(r) => (
          <div className="glass card sm stack sm">
            <div className="row sb">
              <h3>{r.total} user</h3>
              <div className="row">
                <SearchBox placeholder="Cari email, nama, atau IP…" value={q} onSearch={(v) => go(v, 0)} />
                <a className="btn ghost sm press" href={"/api/v1/admin/export/users.csv?" + new URLSearchParams({ kind })} download="ventra-users.csv">
                  <Icon name="download" size={16} />
                  Ekspor CSV
                </a>
              </div>
            </div>
            <div className="achips" role="group" aria-label="Saring user">
              {USER_KINDS.map(([k, t]) => (
                <button key={k} type="button" className={cx("tap", k === kind && "on")} aria-pressed={k === kind} onClick={() => go(q, 0, k)}>
                  {t}
                </button>
              ))}
            </div>
            {r.users.length ? (
              r.users.map((u) => (
                <Link key={u.id} className="urow tap" to={"/admin/user/" + u.id}>
                  <div className="urow-main">
                    <strong>{u.name || (u.is_guest ? "Tamu" : (u.email ?? "").split("@")[0])}</strong>
                    <div className="sub">{u.email || "akun tamu"}</div>
                  </div>
                  <div className="row urow-tags">
                    {u.role === "admin" && <Chip cls="warn">Admin</Chip>}
                    {userChip(u)}
                    <Chip cls="info">{planName(u.plan)}</Chip>
                  </div>
                  <div className="urow-meta sub">
                    {u.missions} misi · login {u.last_login_at ? when(u.last_login_at) : "—"} · daftar {when(u.created_at)}
                    {(u.last_ip || u.created_ip) && " · IP " + (u.last_ip || u.created_ip)}
                  </div>
                </Link>
              ))
            ) : (
              <p className="sub">Tidak ada user yang cocok.</p>
            )}
            <Pager total={r.total} offset={offset} limit={25} go={(o) => go(q, o)} />
          </div>
        )}
      </Loaded>
    </AdminPage>
  );
}

const IpCell = ({ ip, blocked }: { ip: string | null; blocked?: boolean }) =>
  ip ? (
    <span>
      <Link to={"/admin/users?" + new URLSearchParams({ q: ip })}>
        <code>{ip}</code>
      </Link>
      {blocked && (
        <>
          {" "}
          <Chip cls="bad">Diblokir</Chip>
        </>
      )}
    </span>
  ) : (
    <>—</>
  );

function BlockBtn({ ip, why, after }: { ip: string; why: string; after: () => void }) {
  const { busy, run } = useAct();
  return (
    <button
      className="btn ghost sm press danger-t"
      disabled={!!busy}
      onClick={() => {
        if (!confirm("Blokir IP " + ip + "? Semua orang di jaringan itu tidak bisa masuk, daftar, atau membuat akun tamu sampai blokir dibuka.")) return;
        run("b", () => api("/admin/ip-blocks", { method: "POST", json: { ip, reason: why } }), "IP " + ip + " diblokir.", after);
      }}
    >
      <Icon name="ban" size={16} />
      Blokir IP {ip}
    </button>
  );
}

const Info = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="ainfo">
    <div className="sub">{k}</div>
    <div>{children === null || children === undefined || children === "" ? "—" : children}</div>
  </div>
);

interface UserDetail {
  user: AdminUser;
  ip_blocked: { created: boolean; last: boolean };
  usage: { used: number; limit: number };
  missions: Mission[];
  activity: AuditEntry[];
}

export function AdminUser() {
  const { id = "" } = useParams();
  const { user: me } = useSession();
  const nav = useNavigate();
  const s = useLoad(() => api<UserDetail>("/admin/users/" + encodeURIComponent(id)), [id]);
  const { busy, run } = useAct();
  const [confirmText, setConfirmText] = useState("");
  const [delErr, setDelErr] = useState<ApiFailure | null>(null);
  return (
    <AdminPage tab="users">
      <Link className="aback" to="/admin/users">
        <Icon name="back" size={16} />
        Semua user
      </Link>
      <Loaded s={s}>
        {(d) => {
          const u = d.user;
          const self = u.id === me?.id;
          const act = (label: string, path: string) => (
            <button
              className="btn ghost sm press"
              disabled={!!busy}
              onClick={() => run(path, () => api("/admin/users/" + id + path, { method: "POST", json: {} }), label + ": berhasil", s.reload)}
            >
              {label}
            </button>
          );
          const canDelete = !self && u.role !== "admin" && !u.is_guest;
          const anyBlocked = d.ip_blocked.last || d.ip_blocked.created;
          const goal = u.goal === "business" ? "Mulai bisnis" : u.goal === "smart" ? "Beli dengan cerdas" : u.onboarded ? "Lihat-lihat" : "Belum onboarding";
          return (
            <>
              <div className="glass card stack sm">
                <div className="row sb">
                  <div>
                    <h2>{u.name || u.email || "Akun tamu"}</h2>
                    <div className="sub">{u.email || "akun tamu"}</div>
                  </div>
                  <div className="row">
                    {u.role === "admin" && <Chip cls="warn">Admin</Chip>}
                    {userChip(u)}
                  </div>
                </div>
                <div className="agrid info">
                  <Info k="Daftar">{when(u.created_at)}</Info>
                  <Info k="Login terakhir">{u.last_login_at ? when(u.last_login_at) : "—"}</Info>
                  <Info k="Kuota bulan ini">{d.usage.used + " / " + d.usage.limit + " misi"}</Info>
                  <Info k="Total misi">{String(u.missions ?? 0)}</Info>
                  <Info k="IP saat daftar">
                    <IpCell ip={u.created_ip} blocked={d.ip_blocked.created} />
                  </Info>
                  <Info k="IP terakhir">
                    <IpCell ip={u.last_ip} blocked={d.ip_blocked.last} />
                  </Info>
                  <Info k="Tujuan onboarding">{goal}</Info>
                  <Info k="Masuk dengan">{u.is_guest ? "Tamu" : u.has_password ? "Email & kata sandi" : "Google / Apple"}</Info>
                  <Info k="ID">
                    <code>{u.id}</code>
                  </Info>
                </div>
              </div>
              <div className="glass card stack sm">
                <h3>Tindakan</h3>
                <div className="row">
                  <span className="sub">Paket:</span>
                  <div className={cx("seg three aplan", u.plan === "pro" && "p1", u.plan === "team" && "p2")} role="radiogroup" aria-label="Paket">
                    <i className="thumb" />
                    {["free", "pro", "team"].map((p) => (
                      <button
                        key={p}
                        type="button"
                        role="radio"
                        aria-checked={u.plan === p}
                        className={u.plan === p ? "on" : ""}
                        disabled={!!busy}
                        onClick={() => {
                          if (u.plan === p) return;
                          run("plan", () => api("/admin/users/" + id + "/plan", { method: "POST", json: { plan: p } }), "Paket diubah ke " + planName(p), s.reload);
                        }}
                      >
                        {planName(p)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="row">
                  {!u.email_verified && !u.is_guest && act("Verifikasi manual", "/verify")}
                  {!u.email_verified && !u.is_guest && act("Kirim ulang email verifikasi", "/resend")}
                  {!u.is_guest && act("Kirim link atur ulang sandi", "/reset-link")}
                  {!self && act("Keluarkan dari semua sesi", "/revoke")}
                  {!self && (u.last_ip || u.created_ip) && !anyBlocked && (
                    <BlockBtn ip={(u.last_ip || u.created_ip)!} why={"akun " + (u.email || "tamu " + u.id)} after={s.reload} />
                  )}
                </div>
              </div>
              <div className="grid2">
                <div className="glass card sm">
                  <h3>Misi terbaru</h3>
                  {d.missions.length ? d.missions.map((m) => <MissionRow key={m.id} m={m} sub={when(m.created_at)} />) : <p className="sub">Belum ada misi.</p>}
                </div>
                <div className="glass card sm">
                  <h3>Aktivitas</h3>
                  {d.activity.length ? d.activity.map((e) => <AuditRow key={e.id} e={e} compact />) : <p className="sub">Belum ada aktivitas tercatat.</p>}
                </div>
              </div>
              <div className="glass card stack sm adanger">
                <h3>Zona berbahaya</h3>
                {canDelete ? (
                  <>
                    <p className="sub">
                      Menghapus akun ini beserta semua misi, laporan, dan screenshot-nya. Tidak bisa dibatalkan. Ketik <strong>{u.email}</strong> untuk
                      konfirmasi.
                    </p>
                    <input
                      type="email"
                      placeholder={u.email ?? ""}
                      aria-label="Ketik email user untuk konfirmasi"
                      autoComplete="off"
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                    />
                    <div>
                      <button
                        className="btn danger press"
                        disabled={busy === "del" || confirmText.trim().toLowerCase() !== (u.email ?? "").toLowerCase()}
                        onClick={async () => {
                          setDelErr(null);
                          try {
                            await api("/admin/users/" + id, { method: "DELETE", json: { confirm_email: confirmText } });
                            toast("Akun " + u.email + " dihapus.");
                            nav("/admin/users");
                          } catch (e) {
                            setDelErr(asFailure(e));
                          }
                        }}
                      >
                        Hapus akun permanen
                      </button>
                    </div>
                    <div aria-live="polite">
                      <ErrBox e={delErr} />
                    </div>
                  </>
                ) : (
                  <p className="sub">
                    {self
                      ? "Ini akun Anda sendiri, jadi tidak bisa dihapus dari sini."
                      : u.role === "admin"
                        ? `Akun admin tidak bisa dihapus dari sini. Cabut dulu perannya: hapus dari ADMIN_EMAILS di hPanel, atau lewat terminal: npm run cli -- remove-admin ${u.email}`
                        : "Akun tamu tidak punya email untuk dikonfirmasi."}
                  </p>
                )}
              </div>
            </>
          );
        }}
      </Loaded>
    </AdminPage>
  );
}

export function AdminMissions() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get("status") ?? "";
  const q = sp.get("q") ?? "";
  const offset = Math.max(0, Number(sp.get("offset")) || 0);
  const go = (ns: string, nq: string, no: number) => setSp(new URLSearchParams({ status: ns, q: nq, offset: String(no) }));
  const s = useLoad(
    () => api<{ total: number; missions: AdminMission[] }>("/admin/missions?" + new URLSearchParams({ status, q, offset: String(offset), limit: "25" })),
    [status, q, offset],
  );
  return (
    <AdminPage tab="missions">
      <Loaded s={s}>
        {(r) => (
          <div className="glass card sm">
            <div className="row sb">
              <h3>{r.total} misi</h3>
              <div className="row">
                <select className="sel asel" aria-label="Filter status" value={status} onChange={(e) => go(e.target.value, q, 0)}>
                  <option value="">Semua status</option>
                  {Object.entries(STATUS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v[0]}
                    </option>
                  ))}
                </select>
                <SearchBox placeholder="Cari email, isi, atau ID…" value={q} onSearch={(v) => go(status, v, 0)} />
              </div>
            </div>
            {r.missions.length ? (
              r.missions.map((m) => (
                <MissionRow key={m.id} m={m} sub={(m.owner_email || "user terhapus") + " · " + typeName(m.type) + " · " + when(m.created_at)} />
              ))
            ) : (
              <p className="sub">Tidak ada misi yang cocok.</p>
            )}
            <Pager total={r.total} offset={offset} limit={25} go={(o) => go(status, q, o)} />
          </div>
        )}
      </Loaded>
    </AdminPage>
  );
}

interface MissionDetail {
  mission: AdminMission;
  events: MissionEvent[];
  report: Report | null;
  validation: { ok?: boolean; issues?: string[] } | null;
}

export function AdminMission() {
  const { id = "" } = useParams();
  const s = useLoad(() => api<MissionDetail>("/admin/missions/" + encodeURIComponent(id)), [id]);
  const { busy, run } = useAct();
  return (
    <AdminPage tab="missions">
      <Link className="aback" to="/admin/missions">
        <Icon name="back" size={16} />
        Semua misi
      </Link>
      <Loaded s={s}>
        {(d) => {
          const m = d.mission;
          const done = ["completed", "failed", "cancelled"].includes(m.status);
          const ev = d.events.slice().reverse().slice(0, 60);
          return (
            <>
              <div className="glass card stack sm">
                <div className="row">
                  <StatusChip status={m.status} />
                  <span className="sub">{typeName(m.type) + " · " + when(m.created_at)}</span>
                </div>
                <h2>{missionTitle(m)}</h2>
                <div className="sub">
                  Pemilik: {m.owner_email ? <Link to={"/admin/user/" + m.owner}>{m.owner_email}</Link> : "user terhapus"} · ID <code>{m.id}</code>
                </div>
                {m.failure_reason && <div className="err">{m.failure_reason}</div>}
                {d.validation && d.validation.ok === false && (
                  <div className="err">{"Masalah validasi: " + (d.validation.issues ?? []).slice(0, 5).join("; ")}</div>
                )}
                {!done && (
                  <div>
                    <button
                      className="btn ghost sm press"
                      disabled={!!busy}
                      onClick={() => run("cancel", () => api("/admin/missions/" + id + "/cancel", { method: "POST", json: {} }), "Misi dibatalkan.", s.reload)}
                    >
                      Batalkan misi
                    </button>
                  </div>
                )}
                {m.status === "failed" && (
                  <div>
                    <button
                      className="btn sm press"
                      disabled={!!busy}
                      onClick={() => run("retry", () => api("/admin/missions/" + id + "/retry", { method: "POST", json: {} }), "Misi dijalankan ulang.", s.reload)}
                    >
                      <Icon name="refresh" size={16} />
                      Jalankan ulang
                    </button>
                  </div>
                )}
              </div>
              <div className="glass card sm">
                <h3>Input</h3>
                <pre className="apre">{JSON.stringify(m.input, null, 2)}</pre>
              </div>
              <div className="glass card sm">
                <h3>Riwayat proses ({d.events.length})</h3>
                {ev.length ? (
                  ev.map((e) => (
                    <div key={e.id} className="alog compact">
                      <div className="alog-main">
                        <code>{e.type}</code>
                        {e.payload?.label && <span>{String(e.payload.label)}</span>}
                        {e.payload?.reason && <span className="sub">{String(e.payload.reason)}</span>}
                      </div>
                      <div className="alog-meta sub">{when(e.at)}</div>
                    </div>
                  ))
                ) : (
                  <p className="sub">Belum ada.</p>
                )}
              </div>
              {d.report && <ReportView r={d.report} />}
            </>
          );
        }}
      </Loaded>
    </AdminPage>
  );
}

/** Lists that grow with "Muat lebih banyak" (pages of 50, newest first, `before` = last id). */
function usePaged<T extends { id: number }>(load: (before: number) => Promise<T[]>, deps: unknown[]) {
  const [items, setItems] = useState<T[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  async function fetchPage(before: number, reset: boolean) {
    setBusy(true);
    try {
      const page = await load(before);
      setItems((cur) => (reset || !cur ? page : [...cur, ...page]));
      setMore(page.length >= 50);
      setErr(null);
    } catch (e) {
      setErr(asFailure(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    fetchPage(0, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { items, more, busy, err, loadMore: () => items?.length && fetchPage(items[items.length - 1]!.id, false) };
}

const LOG_FILTERS: [string, string][] = [
  ["", "Semua aktivitas"],
  ["auth.", "Masuk & daftar"],
  ["auth.login_failed", "Gagal masuk saja"],
  ["mission.", "Misi"],
  ["auth.guest", "Tamu"],
  ["auth.reset", "Atur ulang sandi"],
  ["admin.", "Tindakan admin"],
  ["admin.ip_", "Blokir IP"],
  ["email.", "Email"],
  ["account.", "Akun"],
];

export function AdminLogs() {
  const [sp, setSp] = useSearchParams();
  const action = sp.get("action") ?? "";
  const q = sp.get("q") ?? "";
  const go = (na: string, nq: string) => setSp(new URLSearchParams({ action: na, q: nq }));
  const p = usePaged<AuditEntry>(
    async (before) => (await api<{ entries: AuditEntry[] }>("/admin/audit?" + new URLSearchParams({ action, q, before: String(before) }))).entries,
    [action, q],
  );
  return (
    <AdminPage tab="logs">
      <div className="glass card sm">
        <div className="row sb">
          <h3>Log aktivitas</h3>
          <div className="row">
            <select className="sel asel" aria-label="Jenis aktivitas" value={action} onChange={(e) => go(e.target.value, q)}>
              {LOG_FILTERS.map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
            <SearchBox placeholder="Cari email atau IP…" value={q} onSearch={(v) => go(action, v)} />
            <a className="btn ghost sm press" href={"/api/v1/admin/export/audit.csv?" + new URLSearchParams({ action, q })} download="ventra-log-aktivitas.csv">
              <Icon name="download" size={16} />
              CSV
            </a>
          </div>
        </div>
        <p className="sub">Catatan ini hanya bisa ditambah, tidak bisa diubah atau dihapus dari aplikasi. Kata sandi dan token tidak pernah dicatat.</p>
        <ErrBox e={p.err} />
        {p.items === null ? <p className="sub">Memuat…</p> : p.items.length ? p.items.map((e) => <AuditRow key={e.id} e={e} />) : <p className="sub">Belum ada log yang cocok.</p>}
        {p.more && (
          <div>
            <button className="btn ghost sm press" disabled={p.busy} onClick={p.loadMore}>
              Muat lebih banyak
            </button>
          </div>
        )}
      </div>
    </AdminPage>
  );
}

export function AdminErrors() {
  const p = usePaged<ErrorEntry>(async (before) => (await api<{ errors: ErrorEntry[] }>("/admin/errors?" + new URLSearchParams({ before: String(before) }))).errors, []);
  return (
    <AdminPage tab="errors">
      <div className="glass card sm">
        <h3>Log error</h3>
        <p className="sub">
          Misi yang gagal karena layanan AI/pencarian, batas riset, validasi laporan, email, atau kesalahan internal. Kunci API tidak pernah ditampilkan.
        </p>
        <ErrBox e={p.err} />
        {p.items === null ? <p className="sub">Memuat…</p> : p.items.length ? p.items.map((e) => <ErrRow key={e.id} e={e} />) : <p className="sub">Tidak ada error tercatat.</p>}
        {p.more && (
          <div>
            <button className="btn ghost sm press" disabled={p.busy} onClick={p.loadMore}>
              Muat lebih banyak
            </button>
          </div>
        )}
      </div>
    </AdminPage>
  );
}

interface IpData {
  blocks: { ip: string; reason: string | null; created_at: string; created_by: string | null }[];
  guest_ips: { ip: string; guests: number; last_at: string; missions: number; blocked: boolean }[];
  your_ip: string | null;
}

export function AdminSecurity() {
  const s = useLoad(() => api<IpData>("/admin/ip-blocks"), []);
  const { busy, run } = useAct();
  const [ip, setIp] = useState("");
  const [why, setWhy] = useState("");
  const [err, setErr] = useState<ApiFailure | null>(null);
  const [days, setDays] = useState("7");
  const [noMissions, setNoMissions] = useState(true);
  async function block(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await api("/admin/ip-blocks", { method: "POST", json: { ip: ip.trim(), reason: why.trim() } });
      toast("IP diblokir.");
      setIp("");
      setWhy("");
      s.reload();
    } catch (x) {
      setErr(asFailure(x));
    }
  }
  const unblock = (addr: string) => (
    <button
      className="btn ghost sm press"
      disabled={!!busy}
      onClick={() => run("u" + addr, () => api("/admin/ip-blocks/" + encodeURIComponent(addr), { method: "DELETE" }), "Blokir " + addr + " dibuka.", s.reload)}
    >
      Buka blokir
    </button>
  );
  return (
    <AdminPage tab="security">
      <Loaded s={s}>
        {(r) => {
          const blocked = new Set(r.blocks.map((b) => b.ip));
          return (
            <>
              <div className="glass card sm stack sm">
                <h3>IP diblokir ({r.blocks.length})</h3>
                <p className="sub">
                  IP yang diblokir tidak bisa masuk, daftar, minta reset sandi, atau membuat akun tamu. IP Anda sekarang: <code>{r.your_ip || "—"}</code> (tidak
                  bisa diblokir agar Anda tidak terkunci).
                </p>
                <form className="row ablock" onSubmit={block}>
                  <input
                    type="text"
                    className="asearch"
                    placeholder="mis. 203.0.113.9"
                    aria-label="Alamat IP"
                    inputMode="decimal"
                    autoComplete="off"
                    value={ip}
                    onChange={(e) => setIp(e.target.value)}
                  />
                  <input type="text" className="asearch" placeholder="Alasan (opsional)" aria-label="Alasan" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} />
                  <button className="btn sm press" type="submit">
                    <Icon name="ban" size={16} />
                    Blokir
                  </button>
                </form>
                <div aria-live="polite">
                  <ErrBox e={err} />
                </div>
                {r.blocks.length ? (
                  r.blocks.map((b) => (
                    <div key={b.ip} className="alog">
                      <div className="alog-main">
                        <code>{b.ip}</code>
                        {b.reason && <span className="sub">{b.reason}</span>}
                        <span className="grow" />
                        {unblock(b.ip)}
                      </div>
                      <div className="alog-meta sub">{"Diblokir " + when(b.created_at) + (b.created_by ? " oleh " + b.created_by : "")}</div>
                    </div>
                  ))
                ) : (
                  <p className="sub">Belum ada IP yang diblokir.</p>
                )}
              </div>
              <div className="glass card sm stack sm">
                <h3>Akun tamu per IP</h3>
                <p className="sub">
                  Setiap jaringan (IP) hanya boleh membuat 1 akun tamu, dan tiap tamu hanya 1 misi. Banyak tamu dari satu IP biasanya berarti seseorang mencoba
                  mengakali batas.
                </p>
                {r.guest_ips.length ? (
                  r.guest_ips.map((g) => (
                    <div key={g.ip} className="alog compact">
                      <div className="alog-main">
                        <Link to={"/admin/users?" + new URLSearchParams({ q: g.ip, kind: "guest" })}>
                          <code>{g.ip}</code>
                        </Link>
                        <Chip cls={g.guests > 1 ? "warn" : ""}>{g.guests + " tamu"}</Chip>
                        <Chip>{g.missions + " misi"}</Chip>
                        {blocked.has(g.ip) && <Chip cls="bad">Diblokir</Chip>}
                        <span className="grow" />
                        {blocked.has(g.ip) ? unblock(g.ip) : <BlockBtn ip={g.ip} why="tamu berulang" after={s.reload} />}
                      </div>
                      <div className="alog-meta sub">{"Terakhir " + when(g.last_at)}</div>
                    </div>
                  ))
                ) : (
                  <p className="sub">Belum ada akun tamu.</p>
                )}
              </div>
              <div className="glass card sm stack sm adanger">
                <h3>Bersihkan akun tamu</h3>
                <p className="sub">Akun tamu tidak bisa dipulihkan setelah keluar, jadi akun lama biasanya hanya memenuhi daftar user.</p>
                <div className="row">
                  <select className="sel asel" aria-label="Umur akun tamu" value={days} onChange={(e) => setDays(e.target.value)}>
                    {[
                      ["", "Semua umur"],
                      ["1", "Lebih dari 1 hari"],
                      ["7", "Lebih dari 7 hari"],
                      ["30", "Lebih dari 30 hari"],
                    ].map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <label className="row ack" htmlFor="nomis">
                    <input type="checkbox" id="nomis" checked={noMissions} onChange={(e) => setNoMissions(e.target.checked)} />
                    Hanya yang belum punya misi
                  </label>
                  <button
                    className="btn danger sm press"
                    disabled={!!busy}
                    onClick={() => {
                      if (!confirm("Hapus akun tamu sesuai filter ini beserta misinya? Tidak bisa dibatalkan.")) return;
                      run(
                        "clean",
                        async () => {
                          const x = await api<{ deleted: number }>("/admin/guests/cleanup", {
                            method: "POST",
                            json: { older_days: days, without_missions: noMissions },
                          });
                          toast(x.deleted + " akun tamu dihapus.");
                        },
                        null,
                        s.reload,
                      );
                    }}
                  >
                    Hapus akun tamu
                  </button>
                </div>
              </div>
            </>
          );
        }}
      </Loaded>
    </AdminPage>
  );
}

interface SystemInfo {
  app_env: string;
  public_base_url: string;
  link_base: string;
  llm: { configured: boolean; provider: string | null; model: string | null; vision_model: string | null; fallbacks: string[] };
  search: { configured: boolean; provider: string | null };
  email: {
    mode: "dev" | "smtp";
    describe: string;
    smtp_host: string | null;
    smtp_port: number;
    smtp_user: string | null;
    password_set: boolean;
    from: string | null;
    dns_check: boolean;
  };
  oauth: { google: boolean; apple: boolean };
  limits: {
    plans: Record<string, number>;
    guest_missions: number;
    guest_per_ip_days: number;
    verify_hours: number;
    reset_minutes: number;
    session_days: number;
  };
  queue?: { concurrency: number; smart_agent: boolean };
  your_ip: string | null;
}

export function AdminSystem() {
  const { user } = useSession();
  const s = useLoad(() => api<SystemInfo>("/admin/system"), []);
  const [to, setTo] = useState("");
  const [sending, setSending] = useState(false);
  const [out, setOut] = useState<{ ok?: string; err?: ApiFailure } | null>(null);
  const ok = (b: boolean, yes = "Aktif", no = "Belum diatur") => <Chip cls={b ? "ok" : "bad"}>{b ? yes : no}</Chip>;
  async function send(e: FormEvent) {
    e.preventDefault();
    setOut(null);
    setSending(true);
    try {
      const x = await api<{ to: string; dev: boolean }>("/admin/test-email", { method: "POST", json: { to: to.trim() || null } });
      setOut({
        ok: x.dev
          ? "Mode pengembangan: email tes tidak benar-benar dikirim — isinya tercetak di log server."
          : "Email tes terkirim ke " + x.to + ". Cek kotak masuk (dan folder spam).",
      });
    } catch (x) {
      setOut({ err: asFailure(x) });
    }
    setSending(false);
  }
  return (
    <AdminPage tab="system">
      <Loaded s={s}>
        {(r) => {
          const e = r.email;
          const L = r.limits;
          return (
            <>
              <div className="grid2">
                <div className="glass card sm stack sm">
                  <div className="row sb">
                    <h3>Email (SMTP)</h3>
                    {ok(e.mode === "smtp", "SMTP aktif", "Mode pengembangan")}
                  </div>
                  {e.mode !== "smtp" && (
                    <div className="err">
                      Email belum benar-benar terkirim: SMTP belum diatur. Isi SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, dan MAIL_FROM di hPanel (Environment
                      variables aplikasi Node.js) atau di .env saat lokal, lalu restart aplikasi.
                    </div>
                  )}
                  <Info k="Status">{e.describe}</Info>
                  <Info k="Server">{e.smtp_host ? e.smtp_host + ":" + e.smtp_port : null}</Info>
                  <Info k="Login">{e.smtp_user}</Info>
                  <Info k="Kata sandi">{e.password_set ? "tersimpan (disembunyikan)" : "belum diisi"}</Info>
                  <Info k="Pengirim">{e.from}</Info>
                  <Info k="Cek domain email (DNS)">{e.dns_check ? "aktif" : "mati"}</Info>
                  <Info k="Link di email">
                    <code>{r.link_base}</code>
                  </Info>
                  <form className="row ablock" onSubmit={send}>
                    <input
                      type="email"
                      className="asearch"
                      placeholder={user?.email ?? ""}
                      aria-label="Kirim email tes ke"
                      autoComplete="off"
                      value={to}
                      onChange={(ev) => setTo(ev.target.value)}
                    />
                    <button className="btn sm press" type="submit" disabled={sending}>
                      <Icon name="mail" size={16} />
                      Kirim email tes
                    </button>
                  </form>
                  <div aria-live="polite">
                    {out?.ok && <div className="okbox">{out.ok}</div>}
                    <ErrBox e={out?.err} />
                  </div>
                </div>
                <div className="glass card sm stack sm">
                  <h3>Layanan</h3>
                  <div className="row sb">
                    <span>AI ({r.llm.provider || "—"})</span>
                    {ok(r.llm.configured)}
                  </div>
                  <Info k="Model utama">{r.llm.model}</Info>
                  <Info k="Model gambar">{r.llm.vision_model}</Info>
                  <Info k="Model cadangan saat sibuk">{r.llm.fallbacks.length ? r.llm.fallbacks.join(", ") : "tidak ada"}</Info>
                  <div className="row sb">
                    <span>Pencarian web ({r.search.provider || "—"})</span>
                    {ok(r.search.configured)}
                  </div>
                  <div className="row sb">
                    <span>Masuk dengan Google</span>
                    {ok(r.oauth.google)}
                  </div>
                  <div className="row sb">
                    <span>Masuk dengan Apple</span>
                    {ok(r.oauth.apple)}
                  </div>
                  {r.queue && (
                    <>
                      <Info k="Misi berjalan bersamaan">{String(r.queue.concurrency)}</Info>
                      <Info k="Agen Smart Purchase">{r.queue.smart_agent ? "aktif" : "mati (pipeline tetap)"}</Info>
                    </>
                  )}
                </div>
              </div>
              <div className="glass card sm stack sm">
                <h3>Batas & aturan</h3>
                <div className="agrid info">
                  <Info k="Misi FREE / bulan">{String(L.plans.free ?? 0)}</Info>
                  <Info k="Misi PRO / bulan">{String(L.plans.pro ?? 0)}</Info>
                  <Info k="Misi TIM / bulan">{String(L.plans.team ?? 0)}</Info>
                  <Info k="Misi per akun tamu">{String(L.guest_missions)}</Info>
                  <Info k="Akun tamu per IP">{L.guest_per_ip_days > 0 ? "1 per " + L.guest_per_ip_days + " hari" : "tanpa batas"}</Info>
                  <Info k="Link verifikasi berlaku">{L.verify_hours + " jam"}</Info>
                  <Info k="Link atur ulang sandi berlaku">{L.reset_minutes + " menit"}</Info>
                  <Info k="Sesi login berlaku">{L.session_days + " hari"}</Info>
                  <Info k="Lingkungan">{r.app_env}</Info>
                  <Info k="IP Anda">
                    <code>{r.your_ip || "—"}</code>
                  </Info>
                </div>
                <p className="sub">
                  Nilai ini diatur lewat Environment variables di hPanel (atau .env saat lokal), mis. GUEST_MISSIONS, GUEST_PER_IP_DAYS, PASSWORD_RESET_MINUTES. Kunci
                  API dan kata sandi tidak pernah ditampilkan di sini.
                </p>
              </div>
            </>
          );
        }}
      </Loaded>
    </AdminPage>
  );
}
