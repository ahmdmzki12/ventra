/** Signed-in pages: dashboard, new mission, history, pricing, settings. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, asFailure, type ApiFailure } from "../api/client";
import type { Mission, Subscription, User } from "../api/types";
import { useSession } from "../app/session";
import { PasswordInput, PwMeter, type PasswordHandle } from "../components/forms";
import { Icon } from "../components/Icon";
import { Chip, ErrBox, GuestSignup, Header, Loading, Page, Tile, useTitle } from "../components/ui";
import { MissionList, useBusinessForm, useSmartForm, useStartMission } from "../features/missions";
import { cx, displayName } from "../lib/format";
import { DISCLAIMER, PLAN_NAME, STATUS } from "../lib/labels";
import { mailLink } from "../lib/site";
import { setTheme, THEME_LABEL, useTheme, type Theme } from "../lib/theme";
import { toast } from "../lib/toast";
import { useT } from "../lib/i18n";

const planChip = (plan: string) => PLAN_NAME[plan] ?? plan.toUpperCase();

/** Accounts made before names existed (or via a provider without one) are asked once, right on the dashboard. */
function NameCard() {
  const { setUser } = useSession();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  return (
    <form
      className="glass card sm namecard"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        setBusy(true);
        try {
          setUser((await api<{ user: User }>("/account/profile", { method: "PATCH", json: { name } })).user);
          toast("Nama disimpan.");
        } catch (x) {
          setErr(asFailure(x));
          setBusy(false);
        }
      }}
    >
      <div className="stack sm grow">
        <label htmlFor="nmq">
          <strong>Bagaimana kami memanggil Anda?</strong>
          <span className="sub"> Nama ini muncul di sapaan dan laporan Anda.</span>
        </label>
        <div className="row nowrap">
          <input type="text" id="nmq" maxLength={80} autoComplete="name" placeholder="Mis. Farrel Abdillah" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn sm press" type="submit" disabled={busy}>
            Simpan
          </button>
        </div>
        <div aria-live="polite">
          <ErrBox e={err} />
        </div>
      </div>
    </form>
  );
}

export function DashboardPage() {
  useTitle("Beranda");
  const { user } = useSession();
  const [data, setData] = useState<{ sub: Subscription; ms: Mission[] } | null>(null);
  const [err, setErr] = useState<ApiFailure | null>(null);
  useEffect(() => {
    Promise.all([api<Subscription>("/subscription"), api<{ missions: Mission[] }>("/missions")]).then(
      ([sub, ms]) => setData({ sub, ms: ms.missions }),
      (e) => setErr(asFailure(e)),
    );
  }, []);
  if (err) return <Page><ErrBox e={err} /></Page>;
  if (!data || !user) return <Loading />;
  const { sub, ms } = data;
  // the bar shows what is left, matching the big number next to it
  const pct = sub.limit ? Math.max(0, Math.min(100, Math.round((sub.remaining / sub.limit) * 100))) : 0;
  return (
    <Page>
      <Header eyebrow="Beranda" title={"Halo, " + displayName(user)} sub="Apa yang ingin Anda putuskan hari ini?" />
      {!user.name && !user.is_guest ? <NameCard /> : null}
      <div className="grid2">
        <Tile
          to="/new/smart"
          icon="shield"
          label="Fitur utama"
          title="Cek penawaran sebelum membayar"
          desc="Kirim tautan atau screenshot iklan; agen AI memeriksa penjual dan mencari harga yang lebih baik."
          green
        />
        <Tile to="/new/business" icon="brief" label="Fitur tambahan" title="Business Starter" desc="Untuk calon penjual: riset peluang, pemasok, dan modal." />
      </div>
      <div className="grid2">
        <div className="glass card stack sm">
          <div className="row sb">
            <h3>{sub.guest ? "Kuota tamu" : "Kuota bulan ini"}</h3>
            <Chip cls="info">{planChip(sub.plan)}</Chip>
          </div>
          <div className="big">
            {sub.remaining}
            <span className="sub"> dari {sub.limit} misi tersisa</span>
          </div>
          <div className="bar" role="progressbar" aria-label="Kuota tersisa" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <i style={{ width: pct + "%" }} />
          </div>
          {sub.guest ? (
            <p className="sub" data-small="1">
              Akun tamu: 1 misi, tanpa ekspor PDF. <GuestSignup text="Daftar gratis" /> untuk 5 misi per bulan dan laporan PDF.
            </p>
          ) : null}
        </div>
        <div className="glass card sm">
          <div className="row sb">
            <h3>Misi terakhir</h3>
            {ms.length > 0 && <Link to="/history">Lihat semua</Link>}
          </div>
          <MissionList list={ms.slice(0, 4)} />
        </div>
      </div>
    </Page>
  );
}

export function NewSmartPage() {
  useTitle("Beli dengan cerdas");
  const form = useSmartForm();
  const { start, busy, err } = useStartMission();
  return (
    <Page>
      <Header eyebrow="Beli dengan cerdas" title="Apa yang ingin Anda beli?" sub="Kirim screenshot atau tautan iklan. Kami periksa penjualnya dan cari penawaran yang sama." />
      <div className="glass card fields">
        {form.node}
        <ErrBox e={err} />
        <div className="form-foot">
          <button className="btn press" disabled={busy} onClick={() => start(form)}>
            Periksa sekarang
          </button>
          <span className="sub">Memakai 1 kuota misi. Bisa dibatalkan kapan saja.</span>
        </div>
      </div>
      <p className="disclaimer">{DISCLAIMER}</p>
    </Page>
  );
}

export function NewBusinessPage() {
  useTitle("Mulai bisnis");
  const form = useBusinessForm();
  const { start, busy, err } = useStartMission();
  return (
    <Page>
      <Header eyebrow="Business Starter" title="Ceritakan tujuan Anda" sub="Kami meriset peluang, memeriksa pemasok, dan menghitung modal Anda." />
      <div className="glass card fields">
        {form.node}
        <ErrBox e={err} />
        <div className="form-foot">
          <button className="btn press" disabled={busy} onClick={() => start(form)}>
            Mulai riset
          </button>
          <span className="sub">Memakai 1 kuota misi. Hasil berupa estimasi dengan asumsi yang dicantumkan.</span>
        </div>
      </div>
    </Page>
  );
}

export function HistoryPage() {
  useTitle("Riwayat");
  const [ms, setMs] = useState<Mission[] | null>(null);
  const [err, setErr] = useState<ApiFailure | null>(null);
  const [f, setF] = useState("");
  useEffect(() => {
    api<{ missions: Mission[] }>("/missions").then((r) => setMs(r.missions), (e) => setErr(asFailure(e)));
  }, []);
  if (err) return <Page><ErrBox e={err} /></Page>;
  if (!ms) return <Loading />;
  return (
    <Page>
      <Header title="Riwayat misi" sub="Semua misi Anda, lengkap dengan statusnya." />
      <div className="field">
        <select className="sel" id="f" aria-label="Filter status" value={f} onChange={(e) => setF(e.target.value)}>
          <option value="">Semua status</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v[0]}
            </option>
          ))}
        </select>
      </div>
      <div className="glass card sm">
        <MissionList list={ms.filter((m) => !f || m.status === f)} filtered={!!f && ms.length > 0} />
      </div>
    </Page>
  );
}

function Feats({ list }: { list: string[] }) {
  const tt = useT();
  return (
    <ul className="feat">
      {list.map((t) => {
        const soon = t.endsWith("*");
        return (
          <li key={t} className={soon ? "is-soon" : undefined}>
            <span className={cx("ck", soon && "soon")}>
              <Icon name={soon ? "clock" : "check"} size={14} />
            </span>
            {soon ? (
              <>
                {t.slice(0, -1)}
                <span className="soon-tag">{tt("segera", "soon")}</span>
              </>
            ) : (
              t
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PricingPage() {
  const t = useT();
  useTitle(t("Harga", "Pricing"));
  const { user } = useSession();
  const cur = user && !user.is_guest ? user.plan : null;
  const cta = (plan: string, label: string, cls = "") =>
    cur === plan ? (
      <button className={"btn block " + cls} disabled>
        {t("Paket Anda saat ini", "Your current plan")}
      </button>
    ) : plan === "free" ? (
      <Link className={"btn block press " + cls} to={user ? "/dashboard" : "/register"}>
        {label}
      </Link>
    ) : (
      <>
        <a
          className={"btn block press " + cls}
          href={mailLink(
            t("Aktivasi paket ", "Plan activation: ") + (plan === "pro" ? "Pro" : t("Tim", "Team")),
            t(
              "Halo Ventra, saya ingin mengaktifkan paket " + (plan === "pro" ? "Pro" : "Tim") + (user?.email ? " untuk akun " + user.email : "") + ".",
              "Hello Ventra, I would like to activate the " + (plan === "pro" ? "Pro" : "Team") + " plan" + (user?.email ? " for the account " + user.email : "") + ".",
            ),
          )}
        >
          {label}
        </a>
        <small className="sub center-t">
          {t("Pembayaran online segera hadir. Untuk sekarang, kirim email dan paket diaktifkan manual.", "Online payment is coming soon. For now, send an email and the plan is activated manually.")}
        </small>
      </>
    );
  return (
    <Page>
      <div className="stack sm center-h">
        <div>
          <span className="eyebrow">{t("Harga", "Pricing")}</span>
        </div>
        <h1>{t("Pilih paket Anda", "Choose your plan")}</h1>
        <p className="sub">{t("Mulai gratis, upgrade kapan saja. Harga dalam Rupiah per bulan, sudah termasuk pajak.", "Start free, upgrade any time. Prices in Indonesian Rupiah per month, tax included.")}</p>
      </div>
      <div className="plans">
        <div className="glass plan">
          <h3>Free</h3>
          <div className="price">
            Rp0<span className="per"> {t("/bulan", "/month")}</span>
          </div>
          <p className="sub">{t("Untuk mencoba Ventra.", "For trying Ventra.")}</p>
          {cta("free", t("Mulai gratis", "Start free"), "ghost")}
          <Feats
            list={t(
              ["5 misi per bulan", "Business Starter & Smart Purchase", "Laporan lengkap dengan sumber", "Hitungan modal, margin & titik impas", "Ekspor PDF ber-watermark"],
              ["5 missions a month", "Business Starter & Smart Purchase", "Full reports with sources", "Capital, margin & break-even figures", "Watermarked PDF export"],
            )}
          />
        </div>
        <div className="glass plan pop">
          <div className="row sb">
            <h3>Pro</h3>
            <Chip cls="info">{t("Paling populer", "Most popular")}</Chip>
          </div>
          <div className="price">
            Rp50.000<span className="per"> {t("/bulan", "/month")}</span>
          </div>
          <p className="sub">{t("Untuk pelaku usaha dan pembeli aktif.", "For business owners and active buyers.")}</p>
          {cta("pro", t("Aktifkan Pro via email", "Activate Pro by email"))}
          <Feats
            list={t(
              [
                "50 misi per bulan (10× Free)",
                "Semua fitur Free",
                "Riset lebih dalam & lebih banyak sumber*",
                "Prioritas antrean saat layanan AI sibuk*",
                "Riwayat laporan tanpa batas",
                "Dukungan lewat email",
              ],
              [
                "50 missions a month (10× Free)",
                "Everything in Free",
                "Deeper research & more sources*",
                "Queue priority when the AI service is busy*",
                "Unlimited report history",
                "Email support",
              ],
            )}
          />
        </div>
        <div className="glass plan team">
          <div className="row sb">
            <h3>{t("Tim", "Team")}</h3>
            <Chip cls="ok">{t("Hemat", "Best value")}</Chip>
          </div>
          <div className="price">
            Rp100.000<span className="per"> {t("/bulan", "/month")}</span>
          </div>
          <p className="sub">{t("Untuk UMKM, komunitas & tim kecil — hingga 5 anggota.", "For small businesses, communities & small teams — up to 5 members.")}</p>
          {cta("team", t("Aktifkan Tim via email", "Activate Team by email"), "ghost")}
          <Feats
            list={t(
              [
                "200 misi per bulan untuk tim (4× Pro)",
                "Hingga 5 anggota, cukup Rp20.000/orang",
                "Semua fitur Pro",
                "Ruang kerja & laporan bersama*",
                "Peran anggota: pemilik, editor, pembaca*",
                "Laporan PDF dengan logo tim*",
                "Ekspor data CSV",
                "Dukungan prioritas (balasan < 24 jam)",
              ],
              [
                "200 missions a month for the team (4× Pro)",
                "Up to 5 members, just Rp20.000/person",
                "Everything in Pro",
                "Shared workspace & reports*",
                "Member roles: owner, editor, viewer*",
                "PDF reports with your team logo*",
                "CSV data export",
                "Priority support (reply < 24 hours)",
              ],
            )}
          />
        </div>
      </div>
      <p className="disclaimer">
        {t(
          'Fitur bertanda "segera" sedang dikembangkan dan akan otomatis aktif untuk paket terkait. Batas misi dihitung oleh server. Pembayaran online belum diaktifkan.',
          'Features marked "soon" are in development and will switch on automatically for the plans that include them. Mission limits are counted by the server. Online payment is not enabled yet.',
        )}
      </p>
    </Page>
  );
}

const THEMES: Theme[] = ["system", "dark", "light"];

export function SettingsPage() {
  useTitle("Pengaturan");
  const { user, setUser, logout } = useSession();
  const nav = useNavigate();
  const theme = useTheme();
  const [sub, setSub] = useState<Subscription | null>(null);
  const [name, setName] = useState(user?.name ?? "");
  const [nmBusy, setNmBusy] = useState(false);
  const [nmErr, setNmErr] = useState<ApiFailure | null>(null);
  const [cur, setCur] = useState("");
  const [nw, setNw] = useState("");
  const [pBusy, setPBusy] = useState(false);
  const [pErr, setPErr] = useState<ApiFailure | null>(null);
  const e1 = useRef<PasswordHandle>(null);
  const e2 = useRef<PasswordHandle>(null);
  const [dataErr, setDataErr] = useState<ApiFailure | null>(null);
  const [conf, setConf] = useState("");
  const [delBusy, setDelBusy] = useState(false);
  const [dErr, setDErr] = useState<ApiFailure | null>(null);

  useEffect(() => {
    api<Subscription>("/subscription").then(setSub, () => {});
  }, []);
  if (!user || !sub) return <Loading />;
  const u = user;
  const ti = THEMES.indexOf(theme);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setNmErr(null);
    setNmBusy(true);
    try {
      setUser((await api<{ user: User }>("/account/profile", { method: "PATCH", json: { name } })).user);
      toast("Nama diperbarui.");
    } catch (x) {
      setNmErr(asFailure(x));
    }
    setNmBusy(false);
  }
  async function changePw(e: FormEvent) {
    e.preventDefault();
    setPErr(null);
    e1.current?.hide();
    e2.current?.hide();
    setPBusy(true);
    try {
      await api("/account/password", { method: "POST", json: { current: cur, new: nw } });
      setCur("");
      setNw("");
      toast("Kata sandi diganti. Perangkat lain sudah dikeluarkan.", 4000);
    } catch (x) {
      setPErr(asFailure(x));
    }
    setPBusy(false);
  }
  async function deleteAccount() {
    if (!confirm("Hapus akun ini selamanya? Semua misi, laporan, dan screenshot ikut terhapus.")) return;
    setDelBusy(true);
    try {
      await api("/account", { method: "DELETE", json: { confirm: conf } });
      setUser(null);
      toast("Akun Anda sudah dihapus.", 4000);
      nav("/");
    } catch (x) {
      setDErr(asFailure(x));
      setDelBusy(false);
    }
  }
  const delDisabled = delBusy || (!u.is_guest && conf.trim().toLowerCase() !== (u.email ?? "").toLowerCase());
  const delBtn = (
    <div>
      <button className="btn danger press" disabled={delDisabled} onClick={deleteAccount}>
        Hapus akun saya
      </button>
    </div>
  );

  return (
    <Page>
      <Header title="Pengaturan" sub="Profil, keamanan, tampilan, dan data Anda." />
      <div className="glass card stack sm">
        <div className="row sb">
          <h3>Profil</h3>
          <Chip cls="info">{planChip(sub.plan)}</Chip>
        </div>
        <p className="sub">
          {u.is_guest ? (
            "Akun tamu"
          ) : (
            <span>
              Email: <strong>{u.email}</strong>
            </span>
          )}
        </p>
        <form className="fields" onSubmit={saveName}>
          <div className="field">
            <label htmlFor="set-nm">Nama tampilan</label>
            <div className="row nowrap">
              <input type="text" id="set-nm" maxLength={80} autoComplete="name" placeholder="Nama Anda" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn sm press" type="submit" disabled={nmBusy}>
                Simpan nama
              </button>
            </div>
          </div>
          <div aria-live="polite">
            <ErrBox e={nmErr} />
          </div>
        </form>
        <p className="sub">
          Misi terpakai {sub.guest ? "" : "bulan ini"}: {sub.used} dari {sub.limit}. <Link to="/pricing">Lihat paket</Link>
        </p>
        <div>
          <button
            className="btn ghost sm press"
            onClick={async () => {
              await logout();
              nav("/");
            }}
          >
            <Icon name="logout" size={16} />
            Keluar
          </button>
        </div>
      </div>

      {!u.is_guest && (
        <div className="glass card stack sm">
          <h3>Keamanan</h3>
          <p className="sub">
            Setelah kata sandi diganti, perangkat lain otomatis dikeluarkan. Lupa kata sandi lama?{" "}
            <button
              type="button"
              className="linkbtn"
              onClick={async () => {
                try {
                  await api("/auth/forgot", { method: "POST", json: { email: u.email } });
                  toast("Link atur ulang dikirim ke " + u.email + ".", 4000);
                } catch (x) {
                  toast(asFailure(x).message, 4000);
                }
              }}
            >
              Kirim link atur ulang
            </button>
            .
          </p>
          <form className="fields" onSubmit={changePw}>
            <div className="field">
              <label htmlFor="pw-cur">Kata sandi saat ini</label>
              <div className="inp has-eye">
                <Icon name="lock" size={20} />
                <PasswordInput ref={e1} id="pw-cur" autoComplete="current-password" placeholder="Kata sandi saat ini" value={cur} onChange={(e) => setCur(e.target.value)} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="pw-new">Kata sandi baru</label>
              <div className="inp has-eye">
                <Icon name="lock" size={20} />
                <PasswordInput
                  ref={e2}
                  id="pw-new"
                  autoComplete="new-password"
                  minLength={8}
                  required
                  placeholder="Minimal 8 karakter"
                  value={nw}
                  onChange={(e) => setNw(e.target.value)}
                />
              </div>
            </div>
            <PwMeter value={nw} />
            <div>
              <button className="btn sm press" type="submit" disabled={pBusy}>
                Ganti kata sandi
              </button>
            </div>
            <div aria-live="polite">
              <ErrBox e={pErr} />
            </div>
          </form>
        </div>
      )}

      <div className="glass card stack sm">
        <h3>Tampilan</h3>
        <p className="sub">Pilih tema. "Otomatis" mengikuti pengaturan perangkat Anda.</p>
        <div className={cx("seg three", ti === 1 && "p1", ti === 2 && "p2")} role="radiogroup" aria-label="Tema">
          <i className="thumb" />
          {THEMES.map((t, j) => (
            <button key={t} type="button" role="radio" className={cx(ti === j && "on")} aria-checked={ti === j} onClick={() => setTheme(t)}>
              {THEME_LABEL[t]}
            </button>
          ))}
        </div>
      </div>

      <div className="glass card stack sm">
        <h3>Data Anda</h3>
        <p className="sub">
          Screenshot yang diunggah disimpan privat di server ini dan dihapus otomatis setelah masa retensi. Anda bisa menghapus semua misi dan laporan sekarang; akun
          tetap ada.
        </p>
        <ErrBox e={dataErr} />
        <div>
          <button
            className="btn ghost press"
            onClick={async () => {
              if (!confirm("Hapus semua misi, laporan, dan screenshot Anda? Tindakan ini tidak bisa dibatalkan.")) return;
              try {
                await api("/account/data", { method: "DELETE" });
                toast("Data dihapus");
                nav("/dashboard");
              } catch (e) {
                setDataErr(asFailure(e));
              }
            }}
          >
            Hapus semua data saya
          </button>
        </div>
      </div>

      <div className="glass card stack sm adanger">
        <h3>Hapus akun</h3>
        {u.is_admin ? (
          <p className="sub">Akun admin tidak bisa dihapus dari sini.</p>
        ) : u.is_guest ? (
          <>
            <p className="sub">Menghapus akun tamu ini beserta misinya.</p>
            {delBtn}
            <div aria-live="polite">
              <ErrBox e={dErr} />
            </div>
          </>
        ) : (
          <>
            <p className="sub">
              Akun, misi, laporan, dan screenshot Anda dihapus permanen. Ketik <strong>{u.email}</strong> untuk konfirmasi.
            </p>
            <input
              type="text"
              id="del-conf"
              autoComplete="off"
              placeholder={u.email ?? ""}
              aria-label="Ketik email Anda untuk konfirmasi"
              value={conf}
              onChange={(e) => setConf(e.target.value)}
            />
            {delBtn}
            <div aria-live="polite">
              <ErrBox e={dErr} />
            </div>
          </>
        )}
      </div>
      <p className="sub center">
        <Link to="/privasi">Kebijakan privasi</Link> · <Link to="/syarat">Syarat penggunaan</Link>
      </p>
    </Page>
  );
}
