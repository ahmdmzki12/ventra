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

export const OAUTH_ERR: Record<string, string> = {
  not_configured: "Masuk dengan akun ini belum diaktifkan di server.",
  cancelled: "Proses masuk dibatalkan.",
  state_mismatch: "Sesi masuk kedaluwarsa atau tidak valid. Silakan coba lagi.",
  email_unverified: "Email akun tersebut belum terverifikasi oleh penyedia.",
  exchange_failed: "Gagal menghubungi penyedia login. Coba lagi sebentar lagi.",
  invalid_token: "Respons dari penyedia login tidak valid. Silakan coba lagi.",
  busy: "Server sedang sibuk. Coba lagi sebentar lagi.",
  not_registered: "Akun Google tersebut belum terdaftar di Ventra. Silakan daftar terlebih dahulu dengan menekan \"Daftar dengan Google\" di bawah.",
  blocked: "Akses dari jaringan ini diblokir. Hubungi admin Ventra jika ini keliru.",
  rate_limited: "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 1 jam.",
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
  useTitle(mode === "register" ? "Daftar" : "Masuk");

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
        `Masuk dengan ${label} belum diaktifkan di server.` +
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
                {k === "login" ? "Masuk" : "Daftar"}
              </button>
            ))}
          </div>
          <div className="swap">
            <div hidden={reg}>
              <h1 className="auth-h">Selamat datang kembali</h1>
              <p className="sub">Masuk untuk melanjutkan misi dan melihat laporan Anda.</p>
            </div>
            <div hidden={!reg}>
              <h1 className="auth-h">Buat akun Anda</h1>
              <p className="sub">Mulai ambil keputusan yang lebih jelas hari ini. Gratis 5 misi per bulan.</p>
            </div>
          </div>
          <div aria-live="polite">
            {oerr && (
              <div className="err" role="alert">
                {OAUTH_ERR[oerr] ?? "Gagal masuk. Silakan coba lagi."}
              </div>
            )}
          </div>
          <div className="social" hidden={!anySocial}>
            <button type="button" className="btn block press social-btn google" hidden={!prov?.google} onClick={() => social("google", "Google")}>
              <GoogleLogo />
              <span className="lbl">{reg ? "Daftar dengan Google" : "Masuk dengan Google"}</span>
            </button>
            <button type="button" className="btn block press social-btn apple" hidden={!prov?.apple} onClick={() => social("apple", "Apple")}>
              <AppleLogo />
              <span className="lbl">{reg ? "Daftar dengan Apple" : "Masuk dengan Apple"}</span>
            </button>
          </div>
          <div className="or" hidden={!anySocial}>
            {reg ? "atau daftar dengan email" : "atau masuk dengan email"}
          </div>
          <form className="fields" onSubmit={submit}>
            <div className="field" hidden={!reg}>
              <label htmlFor="nm">Nama</label>
              <div className="inp">
                <Icon name="user" size={20} />
                <input
                  id="nm"
                  ref={nameRef}
                  type="text"
                  autoComplete="name"
                  maxLength={80}
                  placeholder="Nama lengkap Anda"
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
                  placeholder="nama@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <div className="lblrow">
                <label htmlFor="pw">Kata sandi</label>
                <Link className="forgot" to="/forgot" hidden={reg}>
                  Lupa kata sandi?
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
                  placeholder="Minimal 8 karakter"
                  value={pw}
                  onChange={(e) => setPw(e.target.value)}
                />
              </div>
            </div>
            <PwMeter value={pw} hidden={!reg} />
            <button className="btn block press" type="submit" disabled={busy}>
              {reg ? "Buat akun" : "Masuk"}
            </button>
            <div aria-live="polite">
              <ErrBox e={err} />
            </div>
          </form>
          <button className="btn ghost block press" type="button" onClick={guest}>
            Masuk sebagai tamu
          </button>
          <div aria-live="polite">
            {gerr?.code === "GUEST_LIMIT" ? (
              <div className="err" role="alert">
                {gerr.message}{" "}
                <button
                  type="button"
                  className="linkbtn"
                  onClick={() => {
                    switchTo("register");
                    setTimeout(() => nameRef.current?.focus());
                  }}
                >
                  Daftar sekarang
                </button>
              </div>
            ) : (
              <ErrBox e={gerr} />
            )}
          </div>
          <p className="sub" data-small="1">
            Tamu bisa mencoba 1 misi tanpa email (satu akun tamu per jaringan). Ekspor PDF hanya untuk akun terdaftar.
          </p>
        </div>
      </div>
    </Page>
  );
}
