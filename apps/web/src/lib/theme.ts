import { LS } from "./format";
import { createStore, useStore } from "./store";
import { toast } from "./toast";

export type Theme = "system" | "dark" | "light";
const THEMES: Theme[] = ["system", "dark", "light"];
export const THEME_LABEL: Record<Theme, string> = { system: "Otomatis", dark: "Gelap", light: "Terang" };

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
  toast("Tema: " + THEME_LABEL[nx]);
}

export const useTheme = () => useStore(theme);
