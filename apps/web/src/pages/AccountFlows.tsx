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
import { useT } from "../lib/i18n";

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
  const t = useT();
  useTitle(t("Lupa kata sandi", "Forgot password"));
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
            <h1>{t("Cek email Anda", "Check your email")}</h1>
            <p className="sub">
              {t("Jika ", "If ")}
              <strong>{sentTo}</strong>
              {t(
                " terdaftar di Ventra, kami sudah mengirim link untuk membuat kata sandi baru. Link berlaku 60 menit dan hanya bisa dipakai sekali.",
                " is registered with Ventra, we have sent a link to create a new password. The link is valid for 60 minutes and can be used only once.",
              )}
            </p>
            <p className="vfoot">
              {t("Tidak ada email? Cek folder spam, atau tunggu 1 menit lalu", "No email? Check your spam folder, or wait 1 minute and")}{" "}
              <button type="button" className="linkbtn" onClick={() => setSentTo(null)}>
                {t("coba lagi", "try again")}
              </button>
              .
            </p>
            <Link className="btn ghost block press" to="/login">
              {t("Kembali ke halaman masuk", "Back to sign in")}
            </Link>
          </>
        ) : (
          <>
            <h1>{t("Lupa kata sandi?", "Forgot your password?")}</h1>
            <p className="sub">{t("Masukkan email akun Anda. Kami akan mengirim link untuk membuat kata sandi baru.", "Enter your account email. We will send a link to create a new password.")}</p>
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
                    placeholder={t("nama@email.com", "name@email.com")}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>
              <button className="btn block press" type="submit" disabled={busy}>
                {t("Kirim link atur ulang", "Send reset link")}
              </button>
              <div aria-live="polite">
                <ErrBox e={err} />
              </div>
            </form>
            <p className="vfoot">
              {t("Ingat kata sandi Anda? ", "Remember your password? ")}
              <Link to="/login">{t("Masuk", "Sign in")}</Link>.
            </p>
          </>
        )}
      </div>
    </VCard>
  );
}

/** The link from the email (single use, expires) -> choose a new password -> sign in. */
export function ResetPage() {
  const t = useT();
  useTitle(t("Atur ulang kata sandi", "Reset password"));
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
      setErr({ code: "MISMATCH", message: t("Kedua kata sandi tidak sama.", "The two passwords do not match."), details: {}, status: 0 });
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
        <h1>{expired ? t("Link sudah kedaluwarsa", "The link has expired") : t("Link tidak valid", "Invalid link")}</h1>
        <p className="sub">
          {expired
            ? t("Demi keamanan, link atur ulang hanya berlaku 60 menit.", "For security, reset links are valid for only 60 minutes.")
            : t("Link ini sudah dipakai atau tidak lengkap. Setiap link hanya bisa dipakai satu kali.", "This link has been used or is incomplete. Each link can be used only once.")}
        </p>
        <Link className="btn block press" to="/forgot">
          {t("Minta link baru", "Request a new link")}
        </Link>
        <Link className="btn ghost block press" to="/login">
          {t("Kembali ke halaman masuk", "Back to sign in")}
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
            <h1>{t("Kata sandi diperbarui", "Password updated")}</h1>
            <p className="sub">
              {t(
                "Kata sandi baru Anda sudah aktif dan semua sesi lama sudah dikeluarkan. Silakan masuk dengan kata sandi baru.",
                "Your new password is active and all old sessions have been signed out. Please sign in with the new password.",
              )}
            </p>
            <Link className="btn block press" to="/login">
              {t("Masuk sekarang", "Sign in now")}
            </Link>
          </>
        ) : (
          <>
            <h1>{t("Buat kata sandi baru", "Create a new password")}</h1>
            <p className="sub">
              {t("Untuk akun ", "For the account ")}
              <strong>{who.email}</strong>.
            </p>
            <form className="fields" onSubmit={submit}>
              <div className="field">
                <label htmlFor="np">{t("Kata sandi baru", "New password")}</label>
                <div className="inp has-eye">
                  <Icon name="lock" size={20} />
                  <PasswordInput
                    ref={e1}
                    id="np"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder={t("Minimal 8 karakter", "At least 8 characters")}
                    value={pw}
                    onChange={(e) => setPw(e.target.value)}
                  />
                </div>
              </div>
              <PwMeter value={pw} />
              <div className="field">
                <label htmlFor="np2">{t("Ulangi kata sandi", "Repeat password")}</label>
                <div className="inp has-eye">
                  <Icon name="lock" size={20} />
                  <PasswordInput
                    ref={e2}
                    id="np2"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    placeholder={t("Ketik ulang kata sandi", "Type the password again")}
                    value={pw2}
                    onChange={(e) => setPw2(e.target.value)}
                  />
                </div>
              </div>
              <button className="btn block press" type="submit" disabled={busy}>
                {t("Simpan kata sandi baru", "Save new password")}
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
  const t = useT();
  const { user } = useSession();
  const afterAuth = useAfterAuth();
  const nav = useNavigate();
  return (
    <VCard icon="badge" cls="ok">
      <h1>{t("Email berhasil diverifikasi!", "Email verified!")}</h1>
      <p className="sub">
        {user
          ? t("Akun Anda sudah aktif. Anda bisa mulai menjelajahi Ventra.", "Your account is active. You can start exploring Ventra.")
          : t("Akun Anda sudah aktif. Masuk untuk mulai menjelajahi Ventra.", "Your account is active. Sign in to start exploring Ventra.")}
      </p>
      <button type="button" className="btn block press" onClick={() => (user ? afterAuth(user) : nav("/login"))}>
        {user ? t("Lanjutkan", "Continue") : t("Masuk", "Sign in")}
        <Icon name="arrow" size={18} />
      </button>
    </VCard>
  );
}

/** "Check your inbox" (signed in, not yet verified). Notices a verification done in another tab or device. */
export function VerifyPendingPage() {
  const t = useT();
  useTitle(t("Verifikasi email", "Verify email"));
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
    const iv = setInterval(check, 5000);
    return () => clearInterval(iv);
  }, [setUser]);

  useEffect(() => {
    if (left <= 0) return;
    const to = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(to);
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
        toast(t("Link verifikasi baru sudah dikirim ke ", "A new verification link was sent to ") + user!.email + ".");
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
        {t("Akun Anda hampir siap!", "Your account is almost ready!")}
        <span className="h1b">{t("Verifikasi email Anda untuk melanjutkan.", "Verify your email to continue.")}</span>
      </h1>
      <p className="sub">
        {t("Kami sudah mengirim link konfirmasi ke ", "We have sent a confirmation link to ")}
        <strong>{user.email || t("email Anda", "your email")}</strong>
        {t(
          ". Buka email tersebut dan klik link verifikasi di dalamnya untuk mengaktifkan akun.",
          ". Open that email and click the verification link inside to activate your account.",
        )}
      </p>
      {box && (
        <a className="btn ghost block press" href={box[2]} target="_blank" rel="noopener noreferrer">
          <Icon name="external" size={18} />
          {t("Buka ", "Open ")}
          {box[1]}
        </a>
      )}
      <p className="vnote" hidden={!mailDev}>
        {t(
          "Mode pengembangan: email belum benar-benar dikirim. Link verifikasi tercetak di Terminal tempat server Ventra berjalan.",
          "Development mode: emails are not really sent. The verification link is printed in the Terminal where the Ventra server runs.",
        )}
      </p>
      {flags.mailFailed && (
        <div className="err" role="alert">
          {t(
            'Email verifikasi gagal terkirim karena masalah server email. Coba "Kirim ulang" beberapa saat lagi; jika tetap gagal, hubungi admin.',
            'The verification email could not be sent because of an email server problem. Try "Resend" in a moment; if it still fails, contact the admin.',
          )}
        </div>
      )}
      <p className="vfoot">
        {t("Tidak menerima email? Cek folder spam, atau", "Didn't get the email? Check your spam folder, or")}{" "}
        <button type="button" className="linkbtn" disabled={left > 0 || busy} onClick={resend}>
          {left > 0 ? t(`Kirim ulang (${left} dtk)`, `resend (${left} s)`) : t("Kirim ulang", "resend")}
        </button>
        .
      </p>
      <p className="vfoot">
        {t("Salah alamat email?", "Wrong email address?")}{" "}
        <button
          type="button"
          className="linkbtn"
          onClick={async () => {
            await logout();
            nav("/");
          }}
        >
          {t("Keluar dan daftar ulang", "Sign out and register again")}
        </button>
        .
      </p>
    </VCard>
  );
}

/** The link from the email: success or failure. */
export function VerifyPage() {
  const t = useT();
  useTitle(t("Verifikasi email", "Verify email"));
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

  if (!state) return <Loading text={t("Memverifikasi…", "Verifying…")} />;
  if (!state.fail) return <VerifiedCard />;
  const expired = state.fail.code === "VERIFY_EXPIRED";
  return (
    <VCard icon="warn" cls="bad">
      <h1>{t("Verifikasi gagal", "Verification failed")}</h1>
      <p className="sub">
        {expired
          ? t("Ups, link Anda sudah kedaluwarsa. Tenang, kirim saja link yang baru!", "Oops, your link has expired. No worries, just send a new one!")
          : t("Link ini tidak valid atau sudah pernah dipakai. Kirim link baru untuk mencoba lagi.", "This link is invalid or has already been used. Send a new link to try again.")}
      </p>
      <button
        type="button"
        className="btn block press"
        disabled={busy}
        onClick={async () => {
          if (!user) {
            toast(t("Masuk dulu, lalu kirim ulang link dari halaman verifikasi.", "Sign in first, then resend the link from the verification page."), 4500);
            nav("/login");
            return;
          }
          setBusy(true);
          try {
            await post("/auth/verify/resend");
            toast(t("Link verifikasi baru sudah dikirim ke ", "A new verification link was sent to ") + user.email + ".");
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
        {t("Kirim ulang link", "Resend link")}
      </button>
    </VCard>
  );
}
