import { createStore } from "./store";

/** One message at a time, like the old app: a new toast replaces the current one. */
export const toastStore = createStore<{ id: number; msg: string; ms: number } | null>(null);
let seq = 0;

export function toast(msg: string, ms = 3200) {
  toastStore.set({ id: ++seq, msg, ms });
}
