import { lang, tr } from "../lib/i18n";
import type { ApiErrorBody } from "@ventra/shared";

export interface ApiFailure {
  code: string;
  message: string;
  details: Record<string, any>;
  status: number;
}

export const isApiFailure = (e: unknown): e is ApiFailure => !!e && typeof e === "object" && "code" in e && "message" in e;

/** Any thrown value as an ApiFailure (network errors and bugs included), for error boxes. */
export const asFailure = (e: unknown): ApiFailure =>
  isApiFailure(e) ? e : { code: "ERROR", message: e instanceof Error ? e.message : tr("Terjadi kesalahan.", "Something went wrong."), details: {}, status: 0 };

const unauthListeners = new Set<() => void>();
/** Called when the server answers 401 UNAUTHENTICATED (the session ended or was revoked). Returns an unsubscribe. */
export function onUnauthenticated(fn: () => void): () => void {
  unauthListeners.add(fn);
  return () => unauthListeners.delete(fn);
}

/** Typed fetch for /api/v1. Sends the CSRF header the server requires for cookie sessions (X-VENTRA: 1). */
export async function api<T = any>(path: string, opts: { method?: string; json?: unknown; raw?: Blob; type?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { "X-VENTRA": "1", "X-Ventra-Lang": lang() };
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    body = JSON.stringify(opts.json);
    headers["Content-Type"] = "application/json";
  } else if (opts.raw) {
    body = opts.raw;
    headers["Content-Type"] = opts.type ?? opts.raw.type;
  }
  let r: Response;
  try {
    r = await fetch(path.startsWith("/health") ? path : "/api/v1" + path, { method: opts.method ?? "GET", credentials: "same-origin", headers, body });
  } catch {
    throw { code: "NETWORK", message: tr("Tidak dapat terhubung ke server.", "Cannot reach the server."), details: {}, status: 0 } satisfies ApiFailure;
  }
  const data = (await r.json().catch(() => ({}))) as T & Partial<ApiErrorBody>;
  if (!r.ok) {
    const e = data.error;
    if (r.status === 401 && e?.code === "UNAUTHENTICATED") unauthListeners.forEach((fn) => fn());
    throw { code: e?.code ?? "ERROR", message: e?.message ?? tr("Terjadi kesalahan.", "Something went wrong."), details: e?.details ?? {}, status: r.status } satisfies ApiFailure;
  }
  return data;
}

export const post = <T = any>(path: string, json?: unknown) => api<T>(path, { method: "POST", json: json ?? {} });
