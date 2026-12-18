/** Page-wide behaviours of the old app that are not tied to one component (installed once at startup). */

/** The top bar shrinks after scrolling down a little and grows back near the top (hysteresis avoids flicker). */
function scrollBar() {
  let raf = 0;
  window.addEventListener(
    "scroll",
    () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY || document.documentElement.scrollTop || 0;
        const on = document.body.classList.contains("scrolled");
        if (!on && y > 40) document.body.classList.add("scrolled");
        else if (on && y < 12) document.body.classList.remove("scrolled");
      });
    },
    { passive: true },
  );
}

/*
 * Tap guard. Buttons squish while pressed, which pulls their edges inwards; a press that started near an edge could then
 * be released "outside" the button and the browser would drop the click. If a press starts on a button and is released
 * within that button's original area (plus a little slack), make sure the button receives the click.
 */
const PRESSABLE = ".press,.tap,.btn,.iconbtn,.choice,.seg button,.onb-skip,.nav-item,.linkbtn";
function pressableAt(target: EventTarget | null, x: number, y: number): HTMLElement | null {
  const direct = target instanceof Element ? target.closest<HTMLElement>(PRESSABLE) : null;
  if (direct) return direct;
  // pill buttons are rounded: a press in the corner of the button's box falls just outside its shape
  for (const [dx, dy] of [[12, 0], [-12, 0], [0, 12], [0, -12], [9, 9], [-9, 9], [9, -9], [-9, -9]] as const) {
    const el = document.elementFromPoint(x + dx, y + dy)?.closest<HTMLElement>(PRESSABLE);
    if (el) {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el;
    }
  }
  return null;
}
function tapGuard() {
  let pressed: { el: HTMLElement; r: DOMRect; handled: boolean } | null = null;
  const disabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled === true;
  document.addEventListener(
    "pointerdown",
    (e) => {
      const el = e.button === 0 ? pressableAt(e.target, e.clientX, e.clientY) : null;
      pressed = el && !disabled(el) ? { el, r: el.getBoundingClientRect(), handled: false } : null;
    },
    true,
  );
  document.addEventListener("pointercancel", () => (pressed = null), true);
  document.addEventListener(
    "click",
    (e) => {
      if (pressed && e.target instanceof Node && pressed.el.contains(e.target)) pressed.handled = true;
    },
    true,
  );
  document.addEventListener(
    "pointerup",
    (e) => {
      const p = pressed;
      if (!p) return;
      const { el, r } = p;
      const pad = 10; // released too far away = the user dragged off on purpose
      if (e.clientX < r.left - pad || e.clientX > r.right + pad || e.clientY < r.top - pad || e.clientY > r.bottom + pad) {
        pressed = null;
        return;
      }
      setTimeout(() => {
        if (pressed === p) pressed = null;
        if (!p.handled && !disabled(el) && el.isConnected) el.click();
      }, 80);
    },
    true,
  );
}

/** Cursor light on glass surfaces (mouse/trackpad only; one element updated per frame). */
function cursorLight() {
  if (!window.matchMedia?.("(hover:hover) and (pointer:fine)").matches) return;
  let hl: HTMLElement | null = null;
  let mx = 0;
  let my = 0;
  let raf = 0;
  document.addEventListener(
    "pointermove",
    (e) => {
      hl = e.target instanceof Element ? e.target.closest<HTMLElement>(".glass") : null;
      mx = e.clientX;
      my = e.clientY;
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (!hl) return;
          const r = hl.getBoundingClientRect();
          hl.style.setProperty("--mx", mx - r.left + "px");
          hl.style.setProperty("--my", my - r.top + "px");
        });
      }
    },
    { passive: true },
  );
}

/** Printing / "Simpan PDF": expand every report section and name the file after the mission. */
function printing() {
  let state: { closed: HTMLDetailsElement[]; title: string } | null = null;
  addEventListener("beforeprint", () => {
    const closed = [...document.querySelectorAll<HTMLDetailsElement>("details:not([open])")];
    closed.forEach((d) => (d.open = true));
    const t = document.querySelector("#main h1");
    state = { closed, title: document.title };
    if (t?.textContent) document.title = "Laporan Ventra - " + t.textContent.trim();
  });
  addEventListener("afterprint", () => {
    if (!state) return;
    state.closed.forEach((d) => (d.open = false));
    document.title = state.title;
    state = null;
  });
}

let installed = false;
export function installEffects() {
  if (installed) return;
  installed = true;
  scrollBar();
  tapGuard();
  cursorLight();
  printing();
}
