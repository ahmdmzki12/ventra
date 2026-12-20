import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../components/Icon";

/** A styled replacement for window.confirm(): `if (await confirmDialog({...})) doIt()`. Rendered by <ConfirmHost/>. */
export interface ConfirmOpts {
  title: string;
  message?: string;
  confirm?: string;
  cancel?: string;
  icon?: IconName;
  danger?: boolean;
}

type Pending = ConfirmOpts & { resolve(ok: boolean): void };
let show: ((p: Pending) => void) | null = null;

export function confirmDialog(opts: ConfirmOpts): Promise<boolean> {
  // no host mounted (should not happen): fall back to the browser dialog
  if (!show) return Promise.resolve(window.confirm(opts.title + (opts.message ? "\n\n" + opts.message : "")));
  return new Promise((resolve) => show!({ ...opts, resolve }));
}

export function ConfirmHost() {
  const [p, setP] = useState<Pending | null>(null);
  const okRef = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLElement | null>(null);

  useEffect(() => {
    show = (next) => {
      back.current = document.activeElement as HTMLElement | null;
      setP(next);
    };
    return () => {
      show = null;
    };
  }, []);

  const close = (ok: boolean) => {
    p?.resolve(ok);
    setP(null);
    back.current?.focus?.();
  };

  useEffect(() => {
    if (!p) return;
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(false);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return null;
  return (
    <div className="cfm-back no-print" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div className="cfm glass" role="alertdialog" aria-modal="true" aria-labelledby="cfm-t" aria-describedby={p.message ? "cfm-m" : undefined}>
        <span className={"cfm-ic" + (p.danger ? " bad" : "")}>
          <Icon name={p.icon ?? "logout"} size={22} />
        </span>
        <h2 id="cfm-t">{p.title}</h2>
        {p.message && <p id="cfm-m">{p.message}</p>}
        <div className="cfm-row">
          <button type="button" className="btn ghost press" onClick={() => close(false)}>
            {p.cancel ?? "Batal"}
          </button>
          <button ref={okRef} type="button" className={"btn press" + (p.danger ? " danger" : "")} onClick={() => close(true)}>
            {p.confirm ?? "Ya, lanjutkan"}
          </button>
        </div>
      </div>
    </div>
  );
}
