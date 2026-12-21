import { useT } from "../lib/i18n";
import { useEffect, useState } from "react";
import { createBrowserRouter, Link, Navigate, Outlet, useLocation, useNavigate, useParams, useRouteError } from "react-router";
import { Icon } from "../components/Icon";
import { SplashScreen, Toaster } from "../components/ui";
import { installEffects } from "../lib/effects";
import { ForgotPage, ResetPage, VerifyPage, VerifyPendingPage } from "../pages/AccountFlows";
import { adminRoutes } from "../pages/admin/routes";
import { DashboardPage, HistoryPage, NewBusinessPage, NewSmartPage, PricingPage, SettingsPage } from "../pages/AppPages";
import { AuthPage } from "../pages/AuthPage";
import { HomePage } from "../pages/HomePage";
import { MissionPage } from "../pages/MissionPage";
import { NotFoundPage, OnboardingPage, PrivacyPage, SamplePage, TermsPage } from "../pages/PublicPages";
import { homeFor, useSession } from "./session";
import { BareShell, BodyExtras, GuestShell, UserShell } from "./shells";

const MIN_SPLASH_MS = 1800;
const SPLASH_EXIT_MS = 720;

/** Root: waits for the session, installs page-wide behaviours, jumps to the top when the page changes. */
function Root() {
  const { booted } = useSession();
  const { pathname } = useLocation();
  const [minimumSplashElapsed, setMinimumSplashElapsed] = useState(false);
  const [splashExiting, setSplashExiting] = useState(false);
  const [splashFinished, setSplashFinished] = useState(false);
  const appReady = booted && minimumSplashElapsed;
  useEffect(() => {
    const timer = window.setTimeout(() => setMinimumSplashElapsed(true), MIN_SPLASH_MS);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!appReady || splashFinished) return;

    const splash = document.querySelector<HTMLElement>(".splash");
    const origin = splash?.querySelector<SVGElement>(".splash-mark");
    const target = Array.from(document.querySelectorAll<SVGElement>("[data-ventra-brand] .mark")).find((mark) => {
      const rect = mark.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && getComputedStyle(mark).visibility !== "hidden";
    });
    setSplashExiting(true);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setSplashFinished(true);
      return;
    }

    if (!splash || !origin || !target || typeof origin.animate !== "function") {
      const timer = window.setTimeout(() => setSplashFinished(true), SPLASH_EXIT_MS);
      return () => window.clearTimeout(timer);
    }

    const from = origin.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const clone = origin.cloneNode(true) as SVGElement;
    clone.classList.remove("splash-mark");
    clone.classList.add("splash-flight-mark");
    Object.assign(clone.style, {
      position: "fixed",
      left: `${from.left}px`,
      top: `${from.top}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
      margin: "0",
      transformOrigin: "top left",
      zIndex: "110",
      pointerEvents: "none",
    });
    document.body.append(clone);

    const originVisibility = origin.style.visibility;
    const targetVisibility = target.style.visibility;
    origin.style.visibility = "hidden";
    target.style.visibility = "hidden";

    let finished = false;
    let timer = 0;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      clone.remove();
      origin.style.visibility = originVisibility;
      target.style.visibility = targetVisibility;
      setSplashFinished(true);
    };
    const animation = clone.animate(
      [
        { transform: "translate(0, 0) scale(1)" },
        {
          transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`,
        },
      ],
      { duration: SPLASH_EXIT_MS, easing: "cubic-bezier(.22,.8,.25,1)", fill: "forwards" },
    );
    animation.onfinish = finish;
    timer = window.setTimeout(finish, SPLASH_EXIT_MS + 150);

    return () => {
      window.clearTimeout(timer);
      animation.cancel();
      clone.remove();
      if (!finished) {
        origin.style.visibility = originVisibility;
        target.style.visibility = targetVisibility;
      }
    };
  }, [appReady, splashFinished]);
  useEffect(installEffects, []);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    document.body.classList.remove("scrolled");
    // each page is its own canonical address (the SPA serves one index.html for all of them)
    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "canonical";
      document.head.appendChild(link);
    }
    link.href = "https://ventra.web.id" + pathname;
  }, [pathname]);
  return (
    <>
      <BodyExtras />
      {appReady && <Outlet />}
      {!splashFinished && <SplashScreen exiting={splashExiting} />}
      {appReady && splashFinished && <SessionExpired />}
      <Toaster />
    </>
  );
}

/** Shown once a session ended without "Keluar" (all tabs closed, expired, revoked): the visitor is on a public page now. */
function SessionExpired() {
  const { user, expired, dismissExpired } = useSession();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const onAuth = pathname === "/login" || pathname === "/register";
  const t = useT();
  if (!expired || user || onAuth) return null;
  return (
    <div className="cfm-back no-print" onMouseDown={(e) => e.target === e.currentTarget && dismissExpired()}>
      <div className="cfm glass" role="alertdialog" aria-modal="true" aria-labelledby="sx-t" aria-describedby="sx-m">
        <span className="cfm-ic">
          <Icon name="clock" size={22} />
        </span>
        <h2 id="sx-t">{t("Sesi Anda Telah Berakhir", "Your Session Has Ended")}</h2>
        <p id="sx-m">
          {t(
            "Demi keamanan akun, Anda telah dikeluarkan otomatis. Silakan masuk kembali untuk melanjutkan.",
            "To keep your account secure, you were signed out automatically. Please sign in again to continue.",
          )}
        </p>
        <div className="cfm-row">
          <button type="button" className="btn ghost press" onClick={dismissExpired}>
            {t("Tutup", "Close")}
          </button>
          <button
            type="button"
            className="btn press"
            autoFocus
            onClick={() => {
              dismissExpired();
              nav("/login");
            }}
          >
            {t("Masuk Kembali", "Sign In Again")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Any page that crashes shows this instead of the developer error screen; the rest of the site keeps working. */
function CrashPage() {
  const err = useRouteError();
  const t = useT();
  useEffect(() => {
    console.error(err);
  }, [err]);
  return (
    <div className="page stack">
      <div className="glass card stack sm nf">
        <span className="cfm-ic">
          <Icon name="alert" size={22} />
        </span>
        <h1>{t("Terjadi kesalahan di halaman ini", "Something went wrong on this page")}</h1>
        <p className="sub">
          {t(
            "Maaf, halaman ini gagal ditampilkan. Muat ulang halaman, atau kembali ke beranda. Misi dan laporan Anda tetap aman.",
            "Sorry, this page could not be shown. Reload the page, or go back home. Your missions and reports are safe.",
          )}
        </p>
        <div className="row">
          <button type="button" className="btn press" onClick={() => location.reload()}>
            <Icon name="refresh" size={18} />
            {t("Muat ulang", "Reload")}
          </button>
          <Link className="btn ghost press" to="/" reloadDocument>
            {t("Ke beranda", "Go to home")}
          </Link>
        </div>
      </div>
    </div>
  );
}

/** The app shell depends on who is looking: signed in -> sidebar, otherwise the public top bar. */
function AutoShell() {
  const { user } = useSession();
  const { pathname } = useLocation();
  // the landing page keeps the public layout for everyone (signed-in visitors get a "Dashboard" button there)
  return user && pathname !== "/" ? <UserShell /> : <GuestShell />;
}

/**
 * Pages for signed-in accounts. Where an account belongs comes first: verify the email, then onboarding (new accounts),
 * then everything else.
 */
function RequireAuth({ step }: { step?: "verify" | "onboarding" }) {
  const { user, expired } = useSession();
  // a session that ended goes back to the landing page (with the notice); a visitor who never signed in goes to sign-in
  if (!user) return <Navigate to={expired ? "/" : "/login"} replace />;
  if (step === "verify") return user.email_verified ? <Navigate to={homeFor(user)} replace /> : <Outlet />;
  if (!user.email_verified) return <Navigate to="/verify-email" replace />;
  if (step === "onboarding") return user.onboarded ? <Navigate to="/dashboard" replace /> : <Outlet />;
  if (!user.onboarded) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}

/** Sign-in, sign-up and password reset are for visitors; a signed-in account goes where it belongs. */
function GuestOnly() {
  const { user } = useSession();
  return user ? <Navigate to={homeFor(user)} replace /> : <Outlet />;
}

function OAuthError() {
  const { code } = useParams();
  // an address that is not registered yet belongs on the sign-up tab
  return <AuthPage initial={code === "not_registered" ? "register" : "login"} oauthError={code ?? "unknown"} />;
}

/** A reload of the page shown after a used verification link. */
function VerifyDone() {
  const { user } = useSession();
  return <Navigate to={user ? homeFor(user) : "/login"} replace />;
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <CrashPage />,
    children: [
      // bare cards (no navigation)
      {
        element: <BareShell />,
        children: [
          {
            element: <GuestOnly />,
            children: [
              { path: "/forgot", element: <ForgotPage /> },
              { path: "/reset/link", element: <Navigate to="/forgot" replace /> },
              { path: "/reset/:token", element: <ResetPage /> },
            ],
          },
          { path: "/verify/selesai", element: <VerifyDone /> },
          { path: "/verify/:token", element: <VerifyPage /> },
          { element: <RequireAuth step="verify" />, children: [{ path: "/verify-email", element: <VerifyPendingPage /> }] },
          { element: <RequireAuth step="onboarding" />, children: [{ path: "/onboarding", element: <OnboardingPage /> }] },
        ],
      },
      adminRoutes(<RequireAuth />),
      {
        element: <AutoShell />,
        children: [
          { path: "/", element: <HomePage /> },
          {
            element: <GuestOnly />,
            children: [
              { path: "/login", element: <AuthPage initial="login" /> },
              { path: "/register", element: <AuthPage initial="register" /> },
            ],
          },
          { path: "/oauth-error/:code", element: <OAuthError /> },
          { path: "/pricing", element: <PricingPage /> },
          { path: "/contoh", element: <SamplePage /> },
          { path: "/contoh/:which", element: <SamplePage /> },
          { path: "/privasi", element: <PrivacyPage /> },
          { path: "/syarat", element: <TermsPage /> },
          {
            element: <RequireAuth />,
            children: [
              { path: "/dashboard", element: <DashboardPage /> },
              { path: "/new/smart", element: <NewSmartPage /> },
              { path: "/new/business", element: <NewBusinessPage /> },
              { path: "/missions/:id", element: <MissionPage /> },
              { path: "/history", element: <HistoryPage /> },
              { path: "/settings", element: <SettingsPage /> },
            ],
          },
          { path: "*", element: <NotFoundPage /> },
        ],
      },
    ],
  },
]);
