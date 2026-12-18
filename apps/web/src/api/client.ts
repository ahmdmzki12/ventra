import type { ApiErrorBody } from "@ventra/shared";

export interface ApiFailure {
  code: string;
  message: string;
  details: Record<string, unknown>;
  status: number;
}

/** Typed fetch for /api/v1. Sends the CSRF header the server requires for cookie sessions (X-VENTRA: 1). */
export async function api<T>(path: string, opts: { method?: string; json?: unknown; raw?: Blob; type?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { "X-VENTRA": "1" };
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
    throw { code: "NETWORK", message: "Tidak dapat terhubung ke server.", details: {}, status: 0 } satisfies ApiFailure;
  }
  const data = (await r.json().catch(() => ({}))) as T & Partial<ApiErrorBody>;
  if (!r.ok) {
    const e = data.error;
    throw { code: e?.code ?? "ERROR", message: e?.message ?? "Terjadi kesalahan.", details: e?.details ?? {}, status: r.status } satisfies ApiFailure;
  }
  return data;
}
