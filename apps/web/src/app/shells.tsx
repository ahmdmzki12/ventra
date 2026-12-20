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
import { CONTACT, mailLink, waLink } from "../lib/site";

function ThemeLabel() {
  const t = useTheme();
  return <span className="theme-label">Tema: {THEME_LABEL[t]}</span>;
}

function useLogout() {
  const { logout, user } = useSession();
  const nav = useNavigate();
  return async () => {
    const ok = await confirmDialog({
      title: "Keluar dari Ventra?",
      message: user?.is_guest
        ? "Anda masuk sebagai tamu. Setelah keluar, misi dan laporan tamu ini tidak bisa dibuka lagi."
        : "Anda perlu masuk kembali untuk melihat misi dan laporan Anda.",
      confirm: "Ya, keluar",
      cancel: "Batal",
      icon: "logout",
      danger: !!user?.is_guest,
    });
    if (!ok) return;
    await logout();
    nav("/");
  };
}

export function SiteFooter({ compact }: { compact?: boolean }) {
  return (
    <footer className={cx("sitefoot", compact && "compact")}>
      {!compact && (
        <div className="sf-brand">
          <Brand to="/" />
          <p className="sub">Riset bisnis dan cek penjual online dengan sumber yang bisa ditelusuri.</p>
        </div>
      )}
      {compact ? (
        <nav className="sf-links" aria-label="Tautan situs">
          <Link to="/contoh">Contoh laporan</Link>
          <Link to="/pricing">Harga</Link>
          <Link to="/privasi">Kebijakan privasi</Link>
          <Link to="/syarat">Syarat penggunaan</Link>
        </nav>
      ) : (
        <nav className="sf-cols" aria-label="Tautan situs">
          <div className="sf-col">
            <b>Produk</b>
            <Link to="/new/smart">Beli dengan cerdas</Link>
            <Link to="/new/business">Business Starter</Link>
            <Link to="/contoh">Contoh laporan</Link>
            <Link to="/pricing">Harga</Link>
          </div>
          <div className="sf-col">
            <b>Akun</b>
            <Link to="/login">Masuk</Link>
            <Link to="/register">Daftar gratis</Link>
            <Link to="/forgot">Lupa kata sandi</Link>
          </div>
          <div className="sf-col">
            <b>Legal</b>
            <Link to="/privasi">Kebijakan privasi</Link>
            <Link to="/syarat">Syarat penggunaan</Link>
          </div>
          <div className="sf-col">
            <b>Kontak</b>
            <a href={mailLink()}>{CONTACT.email}</a>
            <a href={waLink()} target="_blank" rel="noopener noreferrer">
              WhatsApp {CONTACT.phone}
            </a>
          </div>
        </nav>
      )}
      <p className="sf-copy">© {new Date().getFullYear()} Ventra · From Complexity to Clarity.</p>
    </footer>
  );
}

/** Landing page sections reachable from the top bar. */
const SECTIONS: [string, string][] = [
  ["fitur", "Fitur"],
  ["cara-kerja", "Cara kerja"],
  ["faq", "FAQ"],
];

const navCls = (extra?: string) => ({ isActive }: { isActive: boolean }) => cx("tap", extra, isActive && "on");

export function GuestShell() {
  const theme = useTheme();
  const { pathname } = useLocation();
  const onAuth = ["/login", "/register"].includes(pathname) || pathname.startsWith("/oauth-error");
  return (
    <div className="guestshell">
      <nav className="topnav glass" aria-label="Navigasi utama">
        <Brand to="/" />
        <div className="tlinks">
          {SECTIONS.map(([id, text]) => (
            <Link key={id} className="tl tap sec-link" to={"/#" + id}>
              {text}
            </Link>
          ))}
          <NavLink className={navCls("tl sec-link")} to="/pricing">
            Harga
          </NavLink>
          <button className="tl theme tap" onClick={cycleTheme} data-theme-btn="1" aria-label={"Ganti tema (sekarang: " + THEME_LABEL[theme] + ")"} title={"Tema: " + THEME_LABEL[theme]}>
            <Icon name="moon" size={18} />
          </button>
          {!onAuth && (
            <>
              <Link className="tl tap hide-xs" to="/login">
                Masuk
              </Link>
              <Link className="btn sm press" to="/register">
                Daftar gratis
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
  const [collapsed, setCollapsed] = useState(LS.get("ventra_side") === "1");
  const toggle = (
    <button
      className="iconbtn side-toggle"
      aria-label={collapsed ? "Perluas menu" : "Ciutkan menu"}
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
  return (
    <div className="side-foot">
      {children}
      <button className="nav-item tap" onClick={cycleTheme} title="Ganti tema" data-theme-btn="1">
        <Icon name="moon" />
        <span className="label">
          <ThemeLabel />
        </span>
      </button>
      <button className="nav-item tap" onClick={logout} title="Keluar">
        <Icon name="logout" />
        <span className="label">Keluar</span>
      </button>
    </div>
  );
}

function MobileButtons({ children }: { children?: ReactNode }) {
  const theme = useTheme();
  const logout = useLogout();
  return (
    <div className="row">
      {children}
      <button className="iconbtn" onClick={cycleTheme} data-theme-btn="1" aria-label={"Ganti tema (sekarang: " + THEME_LABEL[theme] + ")"}>
        <Icon name="moon" size={18} />
      </button>
      <button className="iconbtn" onClick={logout} aria-label="Keluar">
        <Icon name="logout" size={18} />
      </button>
    </div>
  );
}

export function UserShell({ children }: { children?: ReactNode } = {}) {
  const { user } = useSession();
  const { collapsed, toggle } = useCollapsed();
  const admin = !!user?.is_admin;
  return (
    <div className="shell">
      <aside className={cx("side glass", collapsed && "collapsed")} aria-label="Menu">
        <div className="side-head">
          <Brand to="/dashboard" />
          {toggle}
        </div>
        <nav className="side-nav">
          <SideItem to="/dashboard" icon="home" text="Beranda" short="Beranda" />
          <SideItem to="/new/smart" icon="shield" text="Beli dengan cerdas" short="Belanja" />
          <SideItem to="/new/business" icon="brief" text="Mulai bisnis" short="Bisnis" />
          <SideItem to="/history" icon="clock" text="Riwayat" short="Riwayat" />
          <SideItem to="/pricing" icon="tag" text="Harga" short="Harga" extra="hide-m" />
          <SideItem to="/settings" icon="sliders" text="Pengaturan" short="Akun" />
          {admin && <SideItem to="/admin" icon="grid" text="Panel admin" short="Admin" extra="hide-m" />}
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
            <Link className="iconbtn" to="/pricing" aria-label="Harga">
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
          <Link className="nav-item tap" to="/dashboard" title="Kembali ke aplikasi">
            <Icon name="back" />
            <span className="label">Kembali ke aplikasi</span>
          </Link>
        </SideFoot>
      </aside>
      <main className="main">
        <div className="mtop glass">
          {brand}
          <MobileButtons>
            <Link className="iconbtn" to="/dashboard" aria-label="Kembali ke aplikasi">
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
        Lewati ke konten utama
      </button>
      {createPortal(<PrintExtras />, document.body)}
      {createPortal(<ConfirmHost />, document.body)}
    </>
  );
}

function PrintExtras() {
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
        <strong>Ekspor PDF hanya untuk akun terdaftar.</strong>
        <p>Daftar gratis di Ventra untuk menyimpan dan mencetak laporan.</p>
      </div>
    </>
  );
}
