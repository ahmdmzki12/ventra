import { useT } from "../lib/i18n";
import { localizeError } from "../lib/errors-en";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { api, asFailure, post, type ApiFailure } from "../api/client";
import type { Providers, User } from "../api/types";
import { homeFor, useSession } from "../app/session";
import { PasswordInput, PwMeter, type PasswordHandle } from "../components/forms";
import { AppleLogo, GoogleLogo, Icon } from "../components/Icon";
import { ErrBox, Page, useTitle } from "../components/ui";
import { cx } from "../lib/format";
import { flags } from "../lib/labels";
import { toast } from "../lib/toast";

export const OAUTH_ERR: Record<string, [string, string]> = {
  not_configured: ["Masuk dengan akun ini belum diaktifkan di server.", "Signing in with this account is not enabled on the server yet."],
  cancelled: ["Proses masuk dibatalkan.", "Sign-in was cancelled."],
  state_mismatch: ["Sesi masuk kedaluwarsa atau tidak valid. Silakan coba lagi.", "The sign-in session expired or is invalid. Please try again."],
  email_unverified: ["Email akun tersebut belum terverifikasi oleh penyedia.", "That account's email has not been verified by the provider."],
  exchange_failed: ["Gagal menghubungi penyedia login. Coba lagi sebentar lagi.", "Could not reach the sign-in provider. Please try again shortly."],
  invalid_token: ["Respons dari penyedia login tidak valid. Silakan coba lagi.", "The sign-in provider sent an invalid response. Please try again."],
  busy: ["Server sedang sibuk. Coba lagi sebentar lagi.", "The server is busy. Please try again shortly."],
  not_registered: [
    'Akun Google tersebut belum terdaftar di Ventra. Silakan daftar terlebih dahulu dengan menekan "Daftar dengan Google" di bawah.',
    'That Google account is not registered with Ventra yet. Please sign up first with "Sign up with Google" below.',
  ],
  blocked: ["Akses dari jaringan ini diblokir. Hubungi admin Ventra jika ini keliru.", "Access from this network is blocked. Contact the Ventra admin if this is a mistake."],
  rate_limited: ["Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.", "Too many sign-ups from this network. Please try again in 1 hour."],
};

type Mode = "login" | "register";

/** Signs the account in and goes where it belongs (verify email, onboarding, or home). */
export function useAfterAuth() {
  const { setUser } = useSession();
  const nav = useNavigate();
  return (u: User) => {
    setUser(u);
    nav(homeFor(u), { replace: true });
  };
}

const EMAIL_CODES = ["EMAIL_TYPO", "INVALID_EMAIL", "EMAIL_UNDELIVERABLE", "EMAIL_DISPOSABLE", "EMAIL_TAKEN"];

export function AuthPage({ initial, oauthError }: { initial: Mode; oauthError?: string }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [oerr, setOerr] = useState(oauthError);
  const [prov, setProv] = useState<Providers | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiFailure | null>(null);
  const [gerr, setGerr] = useState<ApiFailure | null>(null);
  const pwRef = useRef<PasswordHandle>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const afterAuth = useAfterAuth();
  const t = useT();
  useTitle(mode === "register" ? t("Daftar", "Sign up") : t("Masuk", "Sign in"));

  useEffect(() => setMode(initial), [initial]);
  useEffect(() => setOerr(oauthError), [oauthError]);
  useEffect(() => {
    api<Providers>("/auth/providers").then(setProv, () => {});
  }, []);

  function switchTo(k: Mode) {
    setMode(k);
    setErr(null);
    setOerr(undefined); // a sign-in error does not belong on the other tab
    pwRef.current?.hide();
    history.replaceState(history.state, "", "/" + k);
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setErr(null);
    setBusy(true);
    pwRef.current?.hide();
    try {
      const r = await post<{ user: User; verification_sent?: boolean }>(
        mode === "login" ? "/auth/login" : "/auth/register",
        mode === "login" ? { email, password: pw } : { name, email, password: pw },
      );
      if (r.verification_sent === false) flags.mailFailed = true;
      afterAuth(r.user);
    } catch (e) {
      const f = asFailure(e);
      setErr(f);
      setBusy(false);
      if (EMAIL_CODES.includes(f.code)) emailRef.current?.focus();
    }
  }

  async function guest() {
    setGerr(null);
    try {
      afterAuth((await post<{ user: User }>("/auth/guest")).user);
    } catch (e) {
      setGerr(asFailure(e));
    }
  }

  function social(key: "google" | "apple", label: string) {
    if (prov && !prov[key]) {
      toast(
        t(`Masuk dengan ${label} belum diaktifkan di server.`, `Signing in with ${label} is not enabled on the server yet.`) +
          (prov.dev ? (key === "google" ? " Isi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di .env." : " Isi APPLE_CLIENT_ID dan APPLE_CLIENT_SECRET di .env (butuh HTTPS).") : ""),
        5000,
      );
      return;
    }
    // the server only creates an account from the sign-up tab; the sign-in tab accepts existing accounts only
    location.href = `/api/v1/auth/oauth/${key}/start?intent=${mode}`;
  }

  // providers the server has not been set up for are not shown at all (a "not active" button looks unfinished)
  const anySocial = !!prov && (prov.google || prov.apple);
  const reg = mode === "register";
  return (
    <Page>
      <div className="authwrap">
        <div className="orb" aria-hidden="true" />
        <div className="glass authcard stack sm">
          <div className={cx("seg", reg && "r")} role="tablist">
            <i className="thumb" />
            {(["login", "register"] as const).map((k) => (
              <button key={k} type="button" role="tab" className={cx(mode === k && "on")} aria-selected={mode === k} onClick={() => switchTo(k)}>
                {k === "login" ? t("Masuk", "Sign in") : t("Daftar", "Sign up")}
              </button>
            ))}
          </div>
          <div className="swap">
            <div hidden={reg}>
              <h1 className="auth-h">{t("Selamat datang kembali", "Welcome back")}</h1>
              <p className="sub">{t("Masuk untuk melanjutkan misi dan melihat laporan Anda.", "Sign in to continue your missions and see your reports.")}</p>
            </div>
            <div hidden={!reg}>
              <h1 className="auth-h">{t("Buat akun Anda", "Create your account")}</h1>
              <p className="sub">{t("Mulai ambil keputusan yang lebih jelas hari ini. Gratis 5 misi per bulan.", "Start making clearer decisions today. 5 free missions a month.")}</p>
            </div>
          </div>
          <div aria-live="polite">
            {oerr && (
              <div className="err" role="alert">
                {OAUTH_ERR[oerr] ? t(...OAUTH_ERR[oerr]) : t("Gagal masuk. Silakan coba lagi.", "Sign-in failed. Please try again.")}
              </div>
            )}
          </div>
          <div className="social" hidden={!anySocial}>
            <button type="button" className="btn block press social-btn google" hidden={!prov?.google} onClick={() => social("google", "Google")}>
              <GoogleLogo />
              <span className="lbl">{reg ? t("Daftar dengan Google", "Sign up with Google") : t("Masuk dengan Google", "Sign in with Google")}</span>
            </button>
            <button type="button" className="btn block press social-btn apple" hidden={!prov?.apple} onClick={() => social("apple", "Apple")}>
              <AppleLogo />
              <span className="lbl">{reg ? t("Daftar dengan Apple", "Sign up with Apple") : t("Masuk dengan Apple", "Sign in with Apple")}</span>
            </button>
          </div>
          <div className="or" hidden={!anySocial}>
            {reg ? t("atau daftar dengan email", "or sign up with email") : t("atau masuk dengan email", "or sign in with email")}
          </div>
          <form className="fields" onSubmit={submit}>
            <div className="field" hidden={!reg}>
              <label htmlFor="nm">{t("Nama", "Name")}</label>
              <div className="inp">
                <Icon name="user" size={20} />
                <input
                  id="nm"
                  ref={nameRef}
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  placeholder={t("Nama lengkap Anda", "Your full name")}
                  required={reg}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="em">Email</label>
              <div className="inp">
                <Icon name="mail" size={20} />
                <input
                  id="em"
                  ref={emailRef}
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
            <div className="field">
              <div className="lblrow">
                <label htmlFor="pw">{t("Kata sandi", "Password")}</label>
                <Link className="forgot" to="/forgot" hidden={reg}>
                  {t("Lupa kata sandi?", "Forgot password?")}
                </Link>
              </div>
              <div className="inp has-eye">
                <Icon name="lock" size={20} />
                <PasswordInput
                  ref={pwRef}
                  id="pw"
                  autoComplete={reg ? "new-password" : "current-password"}
                  required
                  minLength={8}
                  placeholder={t("Minimal 8 karakter", "At least 8 characters")}
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                />
              </div>
            </div>
            <PwMeter value={pw} hidden={!reg} />
            <button className="btn block press" type="submit" disabled={busy}>
              {reg ? t("Buat akun", "Create account") : t("Masuk", "Sign in")}
            </button>
            <div aria-live="polite">
              <ErrBox e={err} />
            </div>
          </form>
          <button className="btn ghost block press" type="button" onClick={guest}>
            {t("Masuk sebagai tamu", "Continue as guest")}
          </button>
          <div aria-live="polite">
            {gerr?.code === "GUEST_LIMIT" ? (
              <div className="err" role="alert">
                {localizeError(gerr.message)}{" "}
                <button
                  type="button"
                  className="linkbtn"
                  onClick={() => {
                    switchTo("register");
                    setTimeout(() => nameRef.current?.focus());
                  }}
                >
                  {t("Daftar sekarang", "Sign up now")}
                </button>
              </div>
            ) : (
              <ErrBox e={gerr} />
            )}
          </div>
          <p className="sub" data-small="1">
            {t(
              "Tamu bisa mencoba 1 misi tanpa email (satu akun tamu per jaringan). Ekspor PDF hanya untuk akun terdaftar.",
              "Guests can try 1 mission without an email (one guest account per network). PDF export is for registered accounts only.",
            )}
          </p>
        </div>
      </div>
    </Page>
  );
}
