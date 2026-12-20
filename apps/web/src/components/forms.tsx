import { tr } from "../lib/i18n";
import { forwardRef, useImperativeHandle, useRef, useState, type ComponentProps, type InputHTMLAttributes } from "react";
import { cx } from "../lib/format";
import { Icon } from "./Icon";

/**
 * Password field with show/hide. The state lives here (not read back from the input), the icon always matches it, and
 * the button never steals focus (on phones that collapsed the keyboard, moved the layout, and the next tap missed).
 * A second click arriving within 250 ms of a toggle is the same tap delivered twice - ignored.
 */
export interface PasswordHandle {
  hide(): void;
  focus(): void;
}
export const PasswordInput = forwardRef<PasswordHandle, InputHTMLAttributes<HTMLInputElement>>(function PasswordInput(props, ref) {
  const [shown, setShown] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const last = useRef(0);
  useImperativeHandle(ref, () => ({ hide: () => setShown(false), focus: () => input.current?.focus() }), []);
  const label = shown ? tr("Sembunyikan kata sandi", "Hide password") : tr("Tampilkan kata sandi", "Show password");
  return (
    <>
      <input {...props} ref={input} type={shown ? "text" : "password"} />
      <button
        type="button"
        className="eye"
        aria-controls={props.id}
        aria-pressed={shown}
        aria-label={label}
        title={label}
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault();
          const now = Date.now();
          if (now - last.current < 250) return;
          last.current = now;
          const el = input.current;
          const had = document.activeElement === el;
          const pos = el?.selectionStart ?? null;
          setShown((v) => !v);
          if (had && el) {
            requestAnimationFrame(() => {
              el.focus({ preventScroll: true });
              try {
                if (pos !== null) el.setSelectionRange(pos, pos);
              } catch {
                /* some input types refuse selection */
              }
            });
          }
        }}
      >
        <Icon name={shown ? "eyeoff" : "eye"} size={20} />
      </button>
    </>
  );
});

/** Password strength: guidance only; the server requires just 8+ characters. */
const PW_RULES: [string, string, (v: string) => boolean][] = [
  ["Minimal 8 karakter", "At least 8 characters", (v) => v.length >= 8],
  ["Minimal satu huruf besar (A–Z)", "At least one capital letter (A–Z)", (v) => /[A-Z]/.test(v)],
  ["Minimal satu simbol (!@#$%)", "At least one symbol (!@#$%)", (v) => /[^A-Za-z0-9\s]/.test(v)],
];

export function PwMeter({ value, hidden }: { value: string; hidden?: boolean }) {
  const ok = PW_RULES.map(([, , f]) => f(value));
  const n = ok.filter(Boolean).length;
  const [lv, cls] = n >= 3 ? [tr("Kuat", "Strong"), "ok"] : n === 2 ? [tr("Sedang", "Fair"), "warn"] : [tr("Lemah", "Weak"), "bad"];
  return (
    <div className={cx("pwm", value ? cls : "empty")} aria-live="polite" hidden={hidden}>
      <div className="pwm-head">
        <span className="pwm-ic">
          <Icon name={value && n >= 3 ? "check" : "alert"} size={16} />
        </span>
        <span>{value ? tr("Kekuatan: ", "Strength: ") + lv : tr("Syarat kata sandi yang disarankan", "Recommended password rules")}</span>
      </div>
      <div className="pwm-bars">
        {[0, 1, 2].map((i) => (
          <i key={i} className={cx(!!value && i < Math.max(1, n) && "on")} />
        ))}
      </div>
      <ul>
        {PW_RULES.map(([idText, enText], i) => (
          <li key={idText} className={cx(ok[i] && "met")}>
            <span className="ck">
              <Icon name={ok[i] ? "check" : "x"} size={14} />
            </span>
            <span>{tr(idText, enText)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Rupiah fields: dots appear while typing (5.000.000); the caret stays after the same digit. */
export function formatMoneyTyping(el: HTMLInputElement) {
  const v = el.value;
  const caret = el.selectionStart ?? v.length;
  const digitsBefore = v.slice(0, caret).replace(/\D/g, "").length;
  const digits = v.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 15);
  const out = digits ? Number(digits).toLocaleString("id-ID") : "";
  el.value = out;
  let pos = 0;
  let seen = 0;
  while (pos < out.length && seen < digitsBefore) {
    if (/\d/.test(out[pos]!)) seen++;
    pos++;
  }
  try {
    el.setSelectionRange(pos, pos);
  } catch {
    /* not focusable */
  }
}

export function MoneyInput({ onChange, ...props }: ComponentProps<"input">) {
  return (
    <input
      {...props}
      inputMode="numeric"
      autoComplete="off"
      onChange={(e) => {
        formatMoneyTyping(e.currentTarget);
        onChange?.(e);
      }}
    />
  );
}
