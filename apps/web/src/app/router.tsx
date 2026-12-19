import { useEffect } from "react";
import { createBrowserRouter, Navigate, Outlet, useLocation, useParams } from "react-router";
import { Loading, Toaster } from "../components/ui";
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

/** Root: waits for the session, installs page-wide behaviours, jumps to the top when the page changes. */
function Root() {
  const { booted } = useSession();
  const { pathname } = useLocation();
  useEffect(installEffects, []);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    document.body.classList.remove("scrolled");
  }, [pathname]);
  return (
    <>
      <BodyExtras />
      {booted ? <Outlet /> : <Loading />}
      <Toaster />
    </>
  );
}

/** The app shell depends on who is looking: signed in -> sidebar, otherwise the public top bar. */
function AutoShell() {
  const { user } = useSession();
  return user ? <UserShell /> : <GuestShell />;
}

/**
 * Pages for signed-in accounts. Where an account belongs comes first: verify the email, then onboarding (new accounts),
 * then everything else.
 */
function RequireAuth({ step }: { step?: "verify" | "onboarding" }) {
  const { user } = useSession();
  if (!user) return <Navigate to="/login" replace />;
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
