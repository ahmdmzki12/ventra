/**
 * Persistent shells: the navigation (top bar / sidebar / tab bar) stays mounted; navigating only swaps the page inside
 * it (React Router <Outlet>), so the sidebar never flickers.
 */
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Brand, Icon, Mark, type IconName } from "../components/Icon";
import { cx, LS } from "../lib/format";
import { cycleTheme, THEME_LABEL, useTheme } from "../lib/theme";
import { useSession } from "./session";
import { ConfirmHost, confirmDialog } from "../lib/confirm";
import { CONTACT, mailLink } from "../lib/site";
import { useLang, useT } from "../lib/i18n";

function ThemeLabel() {
  const th = useTheme();
  const t = useT();
  return <span className="theme-label">{t("Tema: ", "Theme: ")}{THEME_LABEL[th]}</span>;
}

function useLogout() {
  const { logout, user } = useSession();
  const nav = useNavigate();
  const t = useT();
  return async () => {
    const ok = await confirmDialog({
      title: t("Keluar dari Ventra?", "Sign out of Ventra?"),
      message: user?.is_guest
        ? t(
            "Anda masuk sebagai tamu. Setelah keluar, misi dan laporan tamu ini tidak bisa dibuka lagi.",
            "You are signed in as a guest. After signing out, this guest's missions and reports can no longer be opened.",
          )
        : t("Anda perlu masuk kembali untuk melihat misi dan laporan Anda.", "You will need to sign in again to see your missions and reports."),
      confirm: t("Ya, keluar", "Yes, sign out"),
      cancel: t("Batal", "Cancel"),
      icon: "logout",
      danger: !!user?.is_guest,
    });
    if (!ok) return;
    await logout();
    nav("/");
  };
}

/** ID / EN switch; the first visit follows the browser language. */
export function LangButton({ className = "tl tap lang-btn" }: { className?: string }) {
  const { lang, setLang } = useLang();
  const next = lang === "id" ? "en" : "id";
  return (
    <button
      type="button"
      className={className}
      onClick={() => setLang(next)}
      aria-label={lang === "id" ? "Ganti bahasa ke English" : "Switch language to Bahasa Indonesia"}
      title={lang === "id" ? "Bahasa: Indonesia" : "Language: English"}
    >
      <Icon name="globe" size={17} />
      <span>{lang.toUpperCase()}</span>
    </button>
  );
}

export function SiteFooter({ compact }: { compact?: boolean }) {
  const t = useT();
  return (
    <footer className={cx("sitefoot", compact && "compact")}>
      {!compact && (
        <div className="sf-brand">
          <Brand to="/" />
          <p className="sub">{t("Riset bisnis dan cek penjual online dengan sumber yang bisa ditelusuri.", "Business research and online seller checks, with sources you can trace.")}</p>
        </div>
      )}
      {compact ? (
        <nav className="sf-links" aria-label={t("Tautan situs", "Site links")}>
          <Link to="/contoh">{t("Contoh laporan", "Sample report")}</Link>
          <Link to="/pricing">{t("Harga", "Pricing")}</Link>
          <Link to="/privasi">{t("Kebijakan privasi", "Privacy policy")}</Link>
          <Link to="/syarat">{t("Syarat penggunaan", "Terms of use")}</Link>
        </nav>
      ) : (
        <nav className="sf-cols" aria-label={t("Tautan situs", "Site links")}>
          <div className="sf-col">
            <b>{t("Produk", "Product")}</b>
            <Link to="/new/smart">{t("Beli dengan cerdas", "Smart Purchase")}</Link>
            <Link to="/new/business">Business Starter</Link>
            <Link to="/contoh">{t("Contoh laporan", "Sample report")}</Link>
            <Link to="/pricing">{t("Harga", "Pricing")}</Link>
          </div>
          <div className="sf-col">
            <b>{t("Akun", "Account")}</b>
            <Link to="/login">{t("Masuk", "Sign in")}</Link>
            <Link to="/register">{t("Daftar gratis", "Sign up free")}</Link>
            <Link to="/forgot">{t("Lupa kata sandi", "Forgot password")}</Link>
          </div>
          <div className="sf-col">
            <b>Legal</b>
            <Link to="/privasi">{t("Kebijakan privasi", "Privacy policy")}</Link>
            <Link to="/syarat">{t("Syarat penggunaan", "Terms of use")}</Link>
          </div>
          <div className="sf-col">
            <b>{t("Kontak", "Contact")}</b>
            <a href={mailLink()}>{CONTACT.email}</a>
            <Link to="/#kontak">{t("Hubungi kami", "Contact us")}</Link>
          </div>
        </nav>
      )}
      <p className="sf-copy">© {new Date().getFullYear()} Ventra · From Complexity to Clarity.</p>
    </footer>
  );
}

/** Landing page sections reachable from the top bar. */
const SECTIONS: [string, string, string][] = [
  ["fitur", "Fitur", "Features"],
  ["cara-kerja", "Cara kerja", "How it works"],
  ["faq", "FAQ", "FAQ"],
];

const navCls = (extra?: string) => ({ isActive }: { isActive: boolean }) => cx("tap", extra, isActive && "on");

export function GuestShell() {
  const theme = useTheme();
  const { pathname } = useLocation();
  const onAuth = ["/login", "/register"].includes(pathname) || pathname.startsWith("/oauth-error");
  const t = useT();
  return (
    <div className="guestshell">
      <nav className="topnav glass" aria-label={t("Navigasi utama", "Main navigation")}>
        <Brand to="/" />
        <div className="tlinks">
          {SECTIONS.map(([id, idText, enText]) => (
            <Link key={id} className="tl tap sec-link" to={"/#" + id}>
              {t(idText, enText)}
            </Link>
          ))}
          <NavLink className={navCls("tl sec-link")} to="/pricing">
            {t("Harga", "Pricing")}
          </NavLink>
          <LangButton />
          <button
            className="tl theme tap"
            onClick={cycleTheme}
            data-theme-btn="1"
            aria-label={t("Ganti tema (sekarang: ", "Change theme (now: ") + THEME_LABEL[theme] + ")"}
            title={t("Tema: ", "Theme: ") + THEME_LABEL[theme]}
          >
            <Icon name="moon" size={18} />
          </button>
          {!onAuth && (
            <>
              <Link className="tl tap hide-xs" to="/login">
                {t("Masuk", "Sign in")}
              </Link>
              <Link className="btn sm press" to="/register">
                {t("Daftar gratis", "Sign up free")}
              </Link>
            </>
          )}
        </div>
      </nav>
      <main className="wrap" id="main">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}

function SideItem({ to, icon, text, short, extra, end }: { to: string; icon: IconName; text: string; short: string; extra?: string; end?: boolean }) {
  return (
    <NavLink className={navCls(cx("nav-item", extra))} to={to} end={end}>
      <Icon name={icon} />
      <span className="label">{text}</span>
      <span className="label-s" aria-hidden="true">
        {short}
      </span>
    </NavLink>
  );
}

function useCollapsed() {
  const t = useT();
  const [collapsed, setCollapsed] = useState(LS.get("ventra_side") === "1");
  const toggle = (
    <button
      className="iconbtn side-toggle"
      aria-label={collapsed ? t("Perluas menu", "Expand menu") : t("Ciutkan menu", "Collapse menu")}
      aria-expanded={!collapsed}
      onClick={() => {
        const c = !collapsed;
        LS.set("ventra_side", c ? "1" : "0");
        setCollapsed(c);
      }}
    >
      <Icon name="chevron" size={18} />
    </button>
  );
  return { collapsed, toggle };
}

function SideFoot({ children }: { children?: ReactNode }) {
  const logout = useLogout();
  const t = useT();
  const { lang, setLang } = useLang();
  return (
    <div className="side-foot">
      {children}
      <button
        className="nav-item tap"
        onClick={() => setLang(lang === "id" ? "en" : "id")}
        title={lang === "id" ? "Ganti bahasa ke English" : "Switch language to Bahasa Indonesia"}
      >
        <Icon name="globe" />
        <span className="label">{lang === "id" ? "Bahasa: Indonesia" : "Language: English"}</span>
      </button>
      <button className="nav-item tap" onClick={cycleTheme} title={t("Ganti tema", "Change theme")} data-theme-btn="1">
        <Icon name="moon" />
        <span className="label">
          <ThemeLabel />
        </span>
      </button>
      <button className="nav-item tap" onClick={logout} title={t("Keluar", "Sign out")}>
        <Icon name="logout" />
        <span className="label">{t("Keluar", "Sign out")}</span>
      </button>
    </div>
  );
}

function MobileButtons({ children }: { children?: ReactNode }) {
  const theme = useTheme();
  const logout = useLogout();
  const t = useT();
  return (
    <div className="row">
      {children}
      <LangButton className="iconbtn lang-mini" />
      <button className="iconbtn" onClick={cycleTheme} data-theme-btn="1" aria-label={t("Ganti tema (sekarang: ", "Change theme (now: ") + THEME_LABEL[theme] + ")"}>
        <Icon name="moon" size={18} />
      </button>
      <button className="iconbtn" onClick={logout} aria-label={t("Keluar", "Sign out")}>
        <Icon name="logout" size={18} />
      </button>
    </div>
  );
}

export function UserShell({ children }: { children?: ReactNode } = {}) {
  const { user } = useSession();
  const { collapsed, toggle } = useCollapsed();
  const t = useT();
  const admin = !!user?.is_admin;
  return (
    <div className="shell">
      <aside className={cx("side glass", collapsed && "collapsed")} aria-label="Menu">
        <div className="side-head">
          <Brand to="/dashboard" />
          {toggle}
        </div>
        <nav className="side-nav">
          <SideItem to="/dashboard" icon="home" text={t("Beranda", "Home")} short={t("Beranda", "Home")} />
          <SideItem to="/new/smart" icon="shield" text={t("Beli dengan cerdas", "Smart Purchase")} short={t("Belanja", "Shop")} />
          <SideItem to="/new/business" icon="brief" text={t("Mulai bisnis", "Start a business")} short={t("Bisnis", "Business")} />
          <SideItem to="/history" icon="clock" text={t("Riwayat", "History")} short={t("Riwayat", "History")} />
          <SideItem to="/pricing" icon="tag" text={t("Harga", "Pricing")} short={t("Harga", "Pricing")} extra="hide-m" />
          <SideItem to="/settings" icon="sliders" text={t("Pengaturan", "Settings")} short={t("Akun", "Account")} />
          {admin && <SideItem to="/admin" icon="grid" text={t("Panel admin", "Admin panel")} short="Admin" extra="hide-m" />}
        </nav>
        <SideFoot />
      </aside>
      <main className="main">
        {/* compact top bar for tablets and phones (the sidebar becomes a bottom tab bar there) */}
        <div className="mtop glass">
          <Brand to="/dashboard" />
          <MobileButtons>
            {admin && (
              <Link className="iconbtn" to="/admin" aria-label="Admin">
                <Icon name="grid" size={18} />
              </Link>
            )}
            <Link className="iconbtn" to="/pricing" aria-label={t("Harga", "Pricing")}>
              <Icon name="tag" size={18} />
            </Link>
          </MobileButtons>
        </div>
        <div id="main">
          {children ?? <Outlet />}
        </div>
        <SiteFooter compact />
      </main>
    </div>
  );
}

export function AdminShell({ nav }: { nav: [string, IconName, string, string, boolean][] }) {
  const { collapsed, toggle } = useCollapsed();
  const t = useT();
  const brand = (
    <div className="admin-brand">
      <Brand to="/admin" />
      <span className="admin-badge">Admin</span>
    </div>
  );
  return (
    <div className="shell admin">
      <aside className={cx("side glass admin-side", collapsed && "collapsed")} aria-label="Menu admin">
        <div className="side-head">
          {brand}
          {toggle}
        </div>
        <nav className="side-nav">
          {nav.map(([k, ic, text, short, onPhone]) => (
            <SideItem key={k} to={"/admin" + (k ? "/" + k : "")} icon={ic} text={text} short={short} extra={onPhone ? "" : "hide-m"} end={!k} />
          ))}
        </nav>
        <SideFoot>
          <Link className="nav-item tap" to="/dashboard" title={t("Kembali ke aplikasi", "Back to the app")}>
            <Icon name="back" />
            <span className="label">{t("Kembali ke aplikasi", "Back to the app")}</span>
          </Link>
        </SideFoot>
      </aside>
      <main className="main">
        <div className="mtop glass">
          {brand}
          <MobileButtons>
            <Link className="iconbtn" to="/dashboard" aria-label={t("Kembali ke aplikasi", "Back to the app")}>
              <Icon name="back" size={18} />
            </Link>
          </MobileButtons>
        </div>
        <div id="main">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

export function BareShell() {
  return (
    <main className="bareshell" id="main">
      <Outlet />
    </main>
  );
}

/** Elements that live directly in <body> in the old app: skip link, print watermark, guest print notice. */
export function BodyExtras() {
  return (
    <>
      <button
        type="button"
        className="skip"
        onClick={() => {
          const m = document.getElementById("main");
          if (m) {
            m.tabIndex = -1;
            m.focus();
          }
        }}
      >
        <SkipText />
      </button>
      {createPortal(<PrintExtras />, document.body)}
      {createPortal(<ConfirmHost />, document.body)}
    </>
  );
}

function SkipText() {
  const t = useT();
  return <>{t("Lewati ke konten utama", "Skip to main content")}</>;
}

function PrintExtras() {
  const t = useT();
  return (
    <>
      {/* pre-rotated geometry, no transforms or opacity layers: print engines flatten the whole page under a rotated fixed layer */}
      <svg className="print-wm print-only" viewBox="0 0 600 600" aria-hidden="true">
        <defs>
          <path id="vwm-line" d="M109.8 490.6 L560.2 230.6" />
        </defs>
        <g fill="#6a5cf0" fillOpacity=".13">
          <polygon points="127.6,249.4 251.3,178.0 238.9,253.1 198.8,276.2" />
          <polygon points="275.5,164.0 341.6,125.9 317.0,280.7 228.5,331.8 237.2,278.3 282.1,252.4 293.6,173.0 271.8,185.6" />
          <text fontSize="64" fontWeight="800" letterSpacing="22" fontFamily="Inter, -apple-system, Segoe UI, Arial, sans-serif">
            <textPath href="#vwm-line" startOffset="50%" textAnchor="middle">
              VENTRA
            </textPath>
          </text>
        </g>
      </svg>
      <div className="print-guest" aria-hidden="true">
        <strong>{t("Ekspor PDF hanya untuk akun terdaftar.", "PDF export is for registered accounts only.")}</strong>
        <p>{t("Daftar gratis di Ventra untuk menyimpan dan mencetak laporan.", "Sign up free at Ventra to save and print reports.")}</p>
      </div>
    </>
  );
}
