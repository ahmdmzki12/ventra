/** Email verification and password reset pages (bare cards outside the app shell). */
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, asFailure, post, type ApiFailure } from "../api/client";
import type { Providers, User } from "../api/types";
import { useSession } from "../app/session";
import { PasswordInput, PwMeter, type PasswordHandle } from "../components/forms";
import { Brand, Icon, type IconName } from "../components/Icon";
import { ErrBox, Loading, useTitle } from "../components/ui";
import { flags } from "../lib/labels";
import { toast } from "../lib/toast";
import { useAfterAuth } from "./AuthPage";

const MAILBOX: [RegExp, string, string][] = [
  [/@(gmail|googlemail)\.com$/i, "Gmail", "https://mail.google.com/mail/u/0/#inbox"],
  [/@(outlook|hotmail|live|msn)\./i, "Outlook", "https://outlook.live.com/mail/"],
  [/@(yahoo|ymail)\./i, "Yahoo Mail", "https://mail.yahoo.com/"],
  [/@(icloud|me|mac)\.com$/i, "iCloud Mail", "https://www.icloud.com/mail"],
];

export function VCard({ icon, cls, children }: { icon: IconName; cls: string; children: ReactNode }) {
  return (
    <div className="page enter">
      <div className="vwrap">
        <div className="glass vcard">
          <div className="vbrand">
            <Brand to="/" />
          </div>
          <div className={"vic " + cls}>
            <Icon name={icon} size={26} />
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

// ---- forgot / reset password ------------------------------------------------------------------------------------
/** Asks for the email; the answer is the same whether or not an account exists. */
export function ForgotPage() {
  useTitle("Lupa kata sandi");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await post("/auth/forgot", { email });
      setSentTo(email.trim());
    } catch (e) {
      setErr(asFailure(e));
    }
    setBusy(false);
  }

  return (
    <VCard icon="key" cls="info">
      <div className="stack sm">
        {sentTo ? (
          <>
            <h1>Cek email Anda</h1>
            <p className="sub">
              Jika <strong>{sentTo}</strong> terdaftar di Ventra, kami sudah mengirim link untuk membuat kata sandi baru. Link berlaku 60 menit dan hanya bisa
              dipakai sekali.
            </p>
            <p className="vfoot">
              Tidak ada email? Cek folder spam, atau tunggu 1 menit lalu{" "}
              <button type="button" className="linkbtn" onClick={() => setSentTo(null)}>
                coba lagi
              </button>
              .
            </p>
            <Link className="btn ghost block press" to="/login">
              Kembali ke halaman masuk
            </Link>
          </>
        ) : (
          <>
            <h1>Lupa kata sandi?</h1>
            <p className="sub">Masukkan email akun Anda. Kami akan mengirim link untuk membuat kata sandi baru.</p>
            <form className="fields" onSubmit={submit}>
              <div className="field">
                <label htmlFor="fe">Email</label>
                <div className="inp">
                  <Icon name="mail" size={20} />
                  <input
                    id="fe"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    required
                    placeholder="nama@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
              <button className="btn block press" type="submit" disabled={busy}>
                Kirim link atur ulang
              </button>
              <div aria-live="polite">
                <ErrBox e={err} />
              </div>
            </form>
            <p className="vfoot">
              Ingat kata sandi Anda? <Link to="/login">Masuk</Link>.
            </p>
          </>
        )}
      </div>
    </VCard>
  );
}

/** The link from the email (single use, expires) -> choose a new password -> sign in. */
export function ResetPage() {
  useTitle("Atur ulang kata sandi");
  const { token: param } = useParams();
  const { setUser } = useSession();
  const [token] = useState(param ?? "");
  const [who, setWho] = useState<{ email: string } | null>(null);
  const [fail, setFail] = useState<ApiFailure | null>(null);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  const e1 = useRef<PasswordHandle>(null);
  const e2 = useRef<PasswordHandle>(null);

  useEffect(() => {
    history.replaceState(history.state, "", "/reset/link"); // keep the secret out of the address bar / history
    api<{ email: string }>("/auth/reset/" + encodeURIComponent(token)).then(setWho, (e) => setFail(asFailure(e)));
  }, [token]);

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setErr(null);
    e1.current?.hide();
    e2.current?.hide();
    if (pw !== pw2) {
      setErr({ code: "MISMATCH", message: "Kedua kata sandi tidak sama.", details: {}, status: 0 });
      e2.current?.focus();
      return;
    }
    setBusy(true);
    try {
      await post("/auth/reset", { token, password: pw });
      setUser(null);
      setDone(true);
    } catch (e) {
      setErr(asFailure(e));
      setBusy(false);
    }
  }

  if (fail) {
    const expired = fail.code === "RESET_EXPIRED";
    return (
      <VCard icon="warn" cls="bad">
        <h1>{expired ? "Link sudah kedaluwarsa" : "Link tidak valid"}</h1>
        <p className="sub">
          {expired ? "Demi keamanan, link atur ulang hanya berlaku 60 menit." : "Link ini sudah dipakai atau tidak lengkap. Setiap link hanya bisa dipakai satu kali."}
        </p>
        <Link className="btn block press" to="/forgot">
          Minta link baru
        </Link>
        <Link className="btn ghost block press" to="/login">
          Kembali ke halaman masuk
        </Link>
      </VCard>
    );
  }
  if (!who) return <Loading />;
  return (
    <VCard icon="key" cls="info">
      <div className="stack sm">
        {done ? (
          <>
            <h1>Kata sandi diperbarui</h1>
            <p className="sub">Kata sandi baru Anda sudah aktif dan semua sesi lama sudah dikeluarkan. Silakan masuk dengan kata sandi baru.</p>
            <Link className="btn block press" to="/login">
              Masuk sekarang
            </Link>
          </>
        ) : (
          <>
            <h1>Buat kata sandi baru</h1>
            <p className="sub">
              Untuk akun <strong>{who.email}</strong>.
            </p>
            <form className="fields" onSubmit={submit}>
              <div className="field">
                <label htmlFor="np">Kata sandi baru</label>
                <div className="inp has-eye">
                  <Icon name="lock" size={20} />
                  <PasswordInput
                    ref={e1}
                    id="np"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder="Minimal 8 karakter"
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                  />
                </div>
              </div>
              <PwMeter value={pw} />
              <div className="field">
                <label htmlFor="np2">Ulangi kata sandi</label>
                <div className="inp has-eye">
                  <Icon name="lock" size={20} />
                  <PasswordInput
                    ref={e2}
                    id="np2"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder="Ketik ulang kata sandi"
                    value={pw2}
                    onChange={(e) => setPw2(e.target.value)}
                  />
                </div>
              </div>
              <button className="btn block press" type="submit" disabled={busy}>
                Simpan kata sandi baru
              </button>
              <div aria-live="polite">
                <ErrBox e={err} />
              </div>
            </form>
          </>
        )}
      </div>
    </VCard>
  );
}

// ---- email verification ------------------------------------------------------------------------------------------
function VerifiedCard() {
  const { user } = useSession();
  const afterAuth = useAfterAuth();
  const nav = useNavigate();
  return (
    <VCard icon="badge" cls="ok">
      <h1>Email berhasil diverifikasi!</h1>
      <p className="sub">{user ? "Akun Anda sudah aktif. Anda bisa mulai menjelajahi Ventra." : "Akun Anda sudah aktif. Masuk untuk mulai menjelajahi Ventra."}</p>
      <button type="button" className="btn block press" onClick={() => (user ? afterAuth(user) : nav("/login"))}>
        {user ? "Lanjutkan" : "Masuk"}
        <Icon name="arrow" size={18} />
      </button>
    </VCard>
  );
}

/** "Check your inbox" (signed in, not yet verified). Notices a verification done in another tab or device. */
export function VerifyPendingPage() {
  useTitle("Verifikasi email");
  const { user, setUser, logout } = useSession();
  const nav = useNavigate();
  const [mailDev, setMailDev] = useState(false);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    api<Providers>("/auth/providers").then((p) => setMailDev(p.mail_dev), () => {});
  }, []);

  useEffect(() => {
    const check = async () => {
      try {
        const r = await api<{ user: User }>("/auth/me");
        setUser(r.user);
        if (r.user.email_verified) setVerified(true);
      } catch {
        /* offline for a moment */
      }
    };
    const t = setInterval(check, 5000);
    return () => clearInterval(t);
  }, [setUser]);

  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  if (verified || user?.email_verified) return <VerifiedCard />;
  if (!user) return null;
  const box = MAILBOX.find(([re]) => re.test(user.email ?? ""));

  async function resend() {
    if (left > 0 || busy) return;
    setBusy(true);
    try {
      const r = await post<{ already_verified?: boolean; cooldown?: number }>("/auth/verify/resend");
      if (r.already_verified) {
        const me = await api<{ user: User }>("/auth/me");
        setUser(me.user);
        setVerified(true);
      } else {
        toast("Link verifikasi baru sudah dikirim ke " + user!.email + ".");
        setLeft(r.cooldown ?? 60);
      }
    } catch (e) {
      const f = asFailure(e);
      if (f.details?.retry_after) setLeft(Number(f.details.retry_after));
      else toast(f.message, 5000);
    }
    setBusy(false);
  }

  return (
    <VCard icon="mail" cls="info">
      <h1>
        Akun Anda hampir siap!<span className="h1b">Verifikasi email Anda untuk melanjutkan.</span>
      </h1>
      <p className="sub">
        Kami sudah mengirim link konfirmasi ke <strong>{user.email || "email Anda"}</strong>. Buka email tersebut dan klik link verifikasi di dalamnya untuk
        mengaktifkan akun.
      </p>
      {box && (
        <a className="btn ghost block press" href={box[2]} target="_blank" rel="noopener noreferrer">
          <Icon name="external" size={18} />
          Buka {box[1]}
        </a>
      )}
      <p className="vnote" hidden={!mailDev}>
        Mode pengembangan: email belum benar-benar dikirim. Link verifikasi tercetak di Terminal tempat server Ventra berjalan.
      </p>
      {flags.mailFailed && (
        <div className="err" role="alert">
          Email verifikasi gagal terkirim karena masalah server email. Coba "Kirim ulang" beberapa saat lagi; jika tetap gagal, hubungi admin.
        </div>
      )}
      <p className="vfoot">
        Tidak menerima email? Cek folder spam, atau{" "}
        <button type="button" className="linkbtn" disabled={left > 0 || busy} onClick={resend}>
          {left > 0 ? `Kirim ulang (${left} dtk)` : "Kirim ulang"}
        </button>
        .
      </p>
      <p className="vfoot">
        Salah alamat email?{" "}
        <button
          type="button"
          className="linkbtn"
          onClick={async () => {
            await logout();
            nav("/");
          }}
        >
          Keluar dan daftar ulang
        </button>
        .
      </p>
    </VCard>
  );
}

/** The link from the email: success or failure. */
export function VerifyPage() {
  useTitle("Verifikasi email");
  const { token } = useParams();
  const { user, setUser } = useSession();
  const nav = useNavigate();
  const [state, setState] = useState<{ fail: ApiFailure | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // StrictMode runs effects twice in development; the link is single use
    ran.current = true;
    (async () => {
      let fail: ApiFailure | null = null;
      try {
        await post("/auth/verify", { token });
      } catch (e) {
        fail = asFailure(e);
      }
      let me: User | null = null;
      try {
        me = (await api<{ user: User }>("/auth/me")).user;
      } catch {
        me = null;
      }
      setUser(me);
      history.replaceState(history.state, "", "/verify/selesai"); // a reload must not re-submit the used link
      setState({ fail: fail && !(me && me.email_verified) ? fail : null });
    })();
  }, [token, setUser]);

  if (!state) return <Loading text="Memverifikasi…" />;
  if (!state.fail) return <VerifiedCard />;
  const expired = state.fail.code === "VERIFY_EXPIRED";
  return (
    <VCard icon="warn" cls="bad">
      <h1>Verifikasi gagal</h1>
      <p className="sub">
        {expired ? "Ups, link Anda sudah kedaluwarsa. Tenang, kirim saja link yang baru!" : "Link ini tidak valid atau sudah pernah dipakai. Kirim link baru untuk mencoba lagi."}
      </p>
      <button
        type="button"
        className="btn block press"
        disabled={busy}
        onClick={async () => {
          if (!user) {
            toast("Masuk dulu, lalu kirim ulang link dari halaman verifikasi.", 4500);
            nav("/login");
            return;
          }
          setBusy(true);
          try {
            await post("/auth/verify/resend");
            toast("Link verifikasi baru sudah dikirim ke " + user.email + ".");
          } catch (e) {
            const f = asFailure(e);
            if (!f.details?.retry_after) {
              toast(f.message, 5000);
              setBusy(false);
              return;
            }
          }
          nav("/verify-email");
        }}
      >
        Kirim ulang link
      </button>
    </VCard>
  );
}
