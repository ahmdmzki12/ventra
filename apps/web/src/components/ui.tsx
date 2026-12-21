import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import type { ApiFailure } from "../api/client";
import { useSession } from "../app/session";
import { cx } from "../lib/format";
import { useStore } from "../lib/store";
import { toastStore } from "../lib/toast";
import { useT } from "../lib/i18n";
import { localizeError } from "../lib/errors-en";
import { Icon, Mark, type IconName } from "./Icon";

export const Chip = ({ children, cls }: { children: ReactNode; cls?: string }) => <span className={cx("chip", cls)}>{children}</span>;

/** A guest who wants more: sign the guest out and open the free sign-up form. */
export function GuestSignup({ text }: { text?: string }) {
  const { logout } = useSession();
  const t = useT();
  const nav = useNavigate();
  return (
    <button
      type="button"
      className="linkbtn"
      onClick={async () => {
        await logout();
        nav("/register");
      }}
    >
      {text ?? t("Daftar gratis", "Sign up free")}
    </button>
  );
}

export function ErrBox({ e }: { e: ApiFailure | null | undefined }) {
  const { user } = useSession();
  const t = useT();
  if (!e) return null;
  return (
    <div className="err" role="alert">
      {localizeError(e.message) || t("Terjadi kesalahan.", "Something went wrong.")}
      {e.code === "PROVIDER_NOT_CONFIGURED" && <div className="sub">{t("Server belum dikonfigurasi: ", "The server is not configured: ")}{((e.details?.missing as string[]) ?? []).join("; ")}</div>}
      {e.code === "QUOTA_EXCEEDED" && (
        <>
          {" "}
          <Link to="/pricing">{t("Lihat paket", "See plans")}</Link>
        </>
      )}
      {e.code === "GUEST_LIMIT" && user?.is_guest && (
        <>
          {" "}
          <GuestSignup />
        </>
      )}
    </div>
  );
}

export function Toaster() {
  const t = useStore(toastStore);
  const [shown, setShown] = useState<typeof t>(null);
  useEffect(() => {
    if (!t) return;
    setShown(t);
    const timer = setTimeout(() => setShown((s) => (s?.id === t.id ? null : s)), t.ms);
    return () => clearTimeout(timer);
  }, [t]);
  if (!shown) return null;
  return (
    <div key={shown.id} className="toast glass" role="status">
      {shown.msg}
    </div>
  );
}

export function Header({ eyebrow, title, sub }: { eyebrow?: string | null; title: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stack sm">
      {eyebrow && (
        <div>
          <span className="eyebrow">{eyebrow}</span>
        </div>
      )}
      <h1>{title}</h1>
      {sub && <p className="sub">{sub}</p>}
    </div>
  );
}

export function Tile({ to, icon, label, title, desc, green }: { to: string; icon: IconName; label: string; title: string; desc: string; green?: boolean }) {
  const t = useT();
  return (
    <Link className={cx("glass tile press", green && "green")} to={to}>
      <span className="ic">
        <Icon name={icon} size={26} />
      </span>
      <div>
        <Chip cls={green ? "ok" : "info"}>{label}</Chip>
      </div>
      <h2>{title}</h2>
      <p className="sub">{desc}</p>
      <span className="go">
        {t("Mulai", "Start")}
        <Icon name="arrow" size={18} />
      </span>
    </Link>
  );
}

/** Page container with the old app's short entrance animation. */
export const Page = ({ children, bare }: { children: ReactNode; bare?: boolean }) => <div className={cx("page enter", !bare && "stack")}>{children}</div>;

export function Loading({ text }: { text?: string }) {
  const t = useT();
  return (
    <div className="page stack">
      <p className="sub">{text ?? t("Memuat…", "Loading…")}</p>
    </div>
  );
}

export function SplashScreen({ exiting = false }: { exiting?: boolean }) {
  const t = useT();
  const splashRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const splash = splashRef.current;
    if (!exiting || !splash) return;
    const source = splash.querySelector<SVGElement>(".splash-mark");
    const targets = document.querySelectorAll<SVGElement>(".topnav .brand .mark, .side-head .brand .mark, .mtop .brand .mark");
    const target = Array.from(targets).find((mark) => {
      const { width, height } = mark.getBoundingClientRect();
      return width > 0 && height > 0;
    });
    if (!source || !target) return;

    const from = source.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const x = to.left + to.width / 2 - from.left - from.width / 2;
    const y = to.top + to.height / 2 - from.top - from.height / 2;
    const scaleX = to.width / from.width;
    const scaleY = to.height / from.height;
    const arc = Math.min(52, Math.max(24, window.innerHeight * 0.055));
    splash.style.setProperty("--flight-x", `${x}px`);
    splash.style.setProperty("--flight-y", `${y}px`);
    splash.style.setProperty("--flight-mid-x", `${x * 0.52}px`);
    splash.style.setProperty("--flight-mid-y", `${y * 0.42 - arc}px`);
    splash.style.setProperty("--flight-scale-x", `${scaleX}`);
    splash.style.setProperty("--flight-scale-y", `${scaleY}`);
    splash.style.setProperty("--flight-mid-scale-x", `${Math.sqrt(scaleX)}`);
    splash.style.setProperty("--flight-mid-scale-y", `${Math.sqrt(scaleY)}`);
  }, [exiting]);
  return (
    <main ref={splashRef} className={cx("splash", exiting && "is-exiting")} role="status" aria-label={t("Memuat Ventra", "Loading Ventra")}>
      <span className="splash-backdrop" aria-hidden="true" />
      <div className="splash-content">
        <Mark className="splash-mark" />
        <span className="splash-word" aria-hidden="true">
          {Array.from("Ventra").map((letter, i) => (
            <span className="splash-letter" key={i} style={{ animationDelay: `${0.18 + i * 0.075}s` }}>
              {letter}
            </span>
          ))}
        </span>
      </div>
    </main>
  );
}

/** document.title the way the old router set it. */
export function useTitle(t: string | null | undefined) {
  useEffect(() => {
    document.title = t ? t.slice(0, 60) + " · Ventra" : "Ventra — From Complexity to Clarity.";
  }, [t]);
}
