import { tr } from "./i18n";
import { LS } from "./format";
import { createStore, useStore } from "./store";
import { toast } from "./toast";

export type Theme = "system" | "dark" | "light";
const THEMES: Theme[] = ["system", "dark", "light"];
/** Read at render time, so it follows the interface language. */
export const THEME_LABEL: Record<Theme, string> = {
  get system() {
    return tr("Otomatis", "Auto");
  },
  get dark() {
    return tr("Gelap", "Dark");
  },
  get light() {
    return tr("Terang", "Light");
  },
};

const initial = (LS.get("ventra_theme") as Theme | null) ?? "system";
const theme = createStore<Theme>(THEMES.includes(initial) ? initial : "system");

export function setTheme(t: Theme) {
  LS.set("ventra_theme", t);
  document.documentElement.setAttribute("data-theme", t);
  theme.set(t);
}

export function cycleTheme() {
  const nx = THEMES[(THEMES.indexOf(theme.get()) + 1) % 3]!;
  setTheme(nx);
  toast(tr("Tema: ", "Theme: ") + THEME_LABEL[nx]);
}

export const useTheme = () => useStore(theme);
