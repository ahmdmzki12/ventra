/**
 * Persistent shells: the navigation (top bar / sidebar / tab bar) stays mounted; navigating only swaps the page inside
 * it (React Router <Outlet>), so the sidebar never flickers.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Brand, Icon, Mark, type IconName } from "../components/Icon";
import { cx, displayName, LS } from "../lib/format";
import { cycleTheme, THEME_LABEL, useTheme } from "../lib/theme";
import { useSession } from "./session";
import { hasFeatureAccess } from "@ventra/shared";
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
  const { user } = useSession();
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
            {user ? (
              <>
                <Link to="/dashboard">{t("Dasbor", "Dashboard")}</Link>
                <Link to="/history">{t("Riwayat misi", "Mission history")}</Link>
                <Link to="/settings">{t("Pengaturan", "Settings")}</Link>
              </>
            ) : (
              <>
                <Link to="/login">{t("Masuk", "Sign in")}</Link>
                <Link to="/register">{t("Daftar gratis", "Sign up free")}</Link>
                <Link to="/forgot">{t("Lupa kata sandi", "Forgot password")}</Link>
              </>
            )}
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

/**
 * Phones and small tablets: everything the desktop bar or sidebar shows in a row opens from one menu button as a sheet
 * from the bottom (same items, same order), so the top bar keeps only the brand and the main action.
 */
function MenuSheet({ open, onClose, label, children }: { open: boolean; onClose(): void; label: string; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const back = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>("a,button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.classList.add("sheet-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("sheet-open");
      back?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="msheet-back no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="msheet glass" role="dialog" aria-modal="true" aria-label={label} ref={panel} onClick={(e) => (e.target as HTMLElement).closest("a,[data-close]") && onClose()}>
        <span className="msheet-grip" aria-hidden="true" />
        {children}
      </div>
    </div>,
    document.body,
  );
}

function SheetLink({ to, icon, children }: { to: string; icon: IconName; children: ReactNode }) {
  return (
    <Link className="sheet-item tap" to={to}>
      <Icon name={icon} size={20} />
      <span>{children}</span>
    </Link>
  );
}

/** Language, theme (and sign-out) rows shared by every sheet; they keep the sheet open so the change is visible. */
function SheetSettings({ withLogout }: { withLogout?: boolean }) {
  const t = useT();
  const theme = useTheme();
  const { lang, setLang } = useLang();
  const logout = useLogout();
  return (
    <>
      <div className="sheet-sep" />
      <button type="button" className="sheet-item tap" onClick={() => setLang(lang === "id" ? "en" : "id")}>
        <Icon name="globe" size={20} />
        <span>{lang === "id" ? "Bahasa" : "Language"}</span>
        <span className="sheet-val">{lang === "id" ? "Indonesia" : "English"}</span>
      </button>
      <button type="button" className="sheet-item tap" onClick={cycleTheme} data-theme-btn="1">
        <Icon name="moon" size={20} />
        <span>{t("Tema", "Theme")}</span>
        <span className="sheet-val">{THEME_LABEL[theme]}</span>
      </button>
      {withLogout && (
        <button type="button" className="sheet-item tap danger-t" data-close="1" onClick={logout}>
          <Icon name="logout" size={20} />
          <span>{t("Keluar", "Sign out")}</span>
        </button>
      )}
    </>
  );
}

function useSheet() {
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  useEffect(() => setOpen(false), [pathname, hash]);
  return { open, show: () => setOpen(true), close: useRef(() => setOpen(false)).current };
}

function MenuButton({ onClick, className = "iconbtn" }: { onClick(): void; className?: string }) {
  const t = useT();
  return (
    <button type="button" className={className} onClick={onClick} aria-haspopup="dialog" aria-label={t("Buka menu", "Open menu")}>
      <Icon name="menu" size={20} />
    </button>
  );
}

export function GuestShell() {
  const theme = useTheme();
  const { pathname } = useLocation();
  const { user } = useSession();
  const onAuth = ["/login", "/register"].includes(pathname) || pathname.startsWith("/oauth-error");
  const t = useT();
  const sheet = useSheet();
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
          <LangButton className="tl tap lang-btn desk-only" />
          <button
            className="tl theme tap desk-only"
            onClick={cycleTheme}
            data-theme-btn="1"
            aria-label={t("Ganti tema (sekarang: ", "Change theme (now: ") + THEME_LABEL[theme] + ")"}
            title={t("Tema: ", "Theme: ") + THEME_LABEL[theme]}
          >
            <Icon name="moon" size={18} />
          </button>
          {user ? (
            <Link className="btn sm press" to="/dashboard">
              {t("Dasbor", "Dashboard")}
              <Icon name="arrow" size={16} />
            </Link>
          ) : (
            !onAuth && (
              <>
                <Link className="tl tap" to="/login">
                  {t("Masuk", "Sign in")}
                </Link>
                <Link className="btn sm press" to="/register">
                  <span className="long-t">{t("Daftar gratis", "Sign up free")}</span>
                  <span className="short-t">{t("Daftar", "Sign up")}</span>
                </Link>
              </>
            )
          )}
          <MenuButton className="tl tap menu-btn mob-only" onClick={sheet.show} />
        </div>
      </nav>
      <MenuSheet open={sheet.open} onClose={sheet.close} label={t("Menu", "Menu")}>
        {SECTIONS.map(([id, idText, enText]) => (
          <SheetLink key={id} to={"/#" + id} icon={id === "fitur" ? "spark" : id === "faq" ? "chat" : "list"}>
            {t(idText, enText)}
          </SheetLink>
        ))}
        <SheetLink to="/pricing" icon="tag">
          {t("Harga", "Pricing")}
        </SheetLink>
        <SheetLink to="/contoh" icon="badge">
          {t("Contoh laporan", "Sample report")}
        </SheetLink>
        {user && (
          <SheetLink to="/dashboard" icon="home">
            {t("Dasbor", "Dashboard")}
          </SheetLink>
        )}
        <SheetSettings withLogout={!!user} />
        {!user && !onAuth && (
          <div className="sheet-cta">
            <Link className="btn ghost press" to="/login">
              {t("Masuk", "Sign in")}
            </Link>
            <Link className="btn press" to="/register">
              {t("Daftar gratis", "Sign up free")}
            </Link>
          </div>
        )}
      </MenuSheet>
      <main className="wrap" id="main">
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}

function SideItem({ to, icon, text, short, extra, end }: { to: string; icon: IconName; text: string; short: string; extra?: string; end?: boolean }) {
  return (
    <NavLink className={navCls(cx("nav-item", extra))} to={to} end={end} title={text}>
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
  // the user's own choice wins; without one, mid-size screens (small laptops, tablets in landscape) start with the slim sidebar
  const [collapsed, setCollapsed] = useState(() => {
    const saved = LS.get("ventra_side");
    return saved ? saved === "1" : typeof matchMedia === "function" && matchMedia("(max-width: 1080px)").matches;
  });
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
      <Link className="nav-item tap" to="/" title={t("Halaman utama Ventra", "Ventra home page")}>
        <Icon name="site" />
        <span className="label">{t("Halaman utama", "Home page")}</span>
      </Link>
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

/** Phone top bar of the app: one menu button; the sheet holds what the desktop sidebar has besides the tab bar items. */
function MobileMenu({ children }: { children?: ReactNode }) {
  const t = useT();
  const { user } = useSession();
  const sheet = useSheet();
  return (
    <>
      <MenuButton onClick={sheet.show} />
      <MenuSheet open={sheet.open} onClose={sheet.close} label={t("Menu akun", "Account menu")}>
        {user && (
          <div className="sheet-who">
            <Icon name="user" size={20} />
            <span>
              <strong>{displayName(user)}</strong>
              {user.email ? <small className="sub">{user.email}</small> : null}
            </span>
          </div>
        )}
        {children}
        <SheetLink to="/" icon="site">
          {t("Halaman utama Ventra", "Ventra home page")}
        </SheetLink>
        <SheetSettings withLogout />
      </MenuSheet>
    </>
  );
}

export function UserShell({ children }: { children?: ReactNode } = {}) {
  const { user } = useSession();
  const { collapsed, toggle } = useCollapsed();
  const t = useT();
  const admin = !!user?.is_admin;
  const hasSmart = !!user && hasFeatureAccess(user.goal, "smart_purchase", user.onboarded);
  const hasBusiness = !!user && hasFeatureAccess(user.goal, "business_starter", user.onboarded);
  const home = hasSmart && !hasBusiness ? "/dashboard/ads" : "/dashboard";
  return (
    <div className="shell">
      <aside className={cx("side glass", collapsed && "collapsed")} aria-label="Menu">
        <div className="side-head">
          <Brand to={home} />
          {toggle}
        </div>
        <nav className="side-nav">
          {hasBusiness && <SideItem to="/dashboard" icon="home" text={t("Rencana usaha", "Business plan")} short={t("Usaha", "Business")} />}
          {hasSmart && <SideItem to="/dashboard/ads" icon="shield" text={t("Dashboard cek iklan", "Ad check dashboard")} short={t("Cek iklan", "Ad check")} />}
          {hasSmart && <SideItem to="/new/smart" icon="upload" text={t("Periksa iklan", "Check an ad")} short={t("Periksa", "Check")} />}
          {hasBusiness && <SideItem to="/new/business" icon="brief" text={t("Business Starter", "Business Starter")} short={t("Bisnis", "Business")} />}
          {hasSmart && <SideItem to="/history/ads" icon="clock" text={t("Riwayat cek iklan", "Ad check history")} short={t("Riwayat cek", "Ad history")} />}
          {hasBusiness && <SideItem to="/history/business" icon="clock" text={t("Riwayat bisnis", "Business history")} short={t("Riwayat usaha", "Business history")} />}
          <SideItem to="/pricing" icon="tag" text={t("Harga", "Pricing")} short={t("Harga", "Pricing")} extra="hide-m" />
          <SideItem to="/settings" icon="sliders" text={t("Pengaturan", "Settings")} short={t("Akun", "Account")} />
          {admin && <SideItem to="/admin" icon="grid" text={t("Panel admin", "Admin panel")} short="Admin" extra="hide-m" />}
        </nav>
        <SideFoot />
      </aside>
      <main className="main">
        {/* compact top bar for tablets and phones (the sidebar becomes a bottom tab bar there) */}
        <div className="mtop glass">
          <Brand to={home} />
          <MobileMenu>
            <SheetLink to="/pricing" icon="tag">
              {t("Harga", "Pricing")}
            </SheetLink>
            <SheetLink to="/contoh" icon="badge">
              {t("Contoh laporan", "Sample report")}
            </SheetLink>
            {admin && (
              <SheetLink to="/admin" icon="grid">
                {t("Panel admin", "Admin panel")}
              </SheetLink>
            )}
          </MobileMenu>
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
          <MobileMenu>
            <SheetLink to="/dashboard" icon="back">
              {t("Kembali ke aplikasi", "Back to the app")}
            </SheetLink>
          </MobileMenu>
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
