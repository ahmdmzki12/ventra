import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { isBlockedIp, systemResolver, UnsafeUrl, validatePublicUrl, type Resolver } from "../lib/safe-url.js";
import { FetchError } from "../pipeline/errors.js";
import { parseHtml, structuredData, structuredText } from "./html.js";

export interface FetchedPage {
  url: string;
  title: string;
  text: string;
  structured: Record<string, string>;
  /** direct | reader (read by the page-reading service) | direct+reader */
  via: string;
}

export interface RawResponse {
  status: number;
  headers: Record<string, string | undefined>;
  body: Buffer;
}

/** One GET without following redirects; reads at most maxBytes. */
export type HttpGet = (url: URL, o: { timeoutMs: number; maxBytes: number }) => Promise<RawResponse>;

/**
 * DNS lookup used for the real connection: every resolved address must be public. Because the check runs on the
 * address the socket really connects to, a hostname that changes its answer after validation (DNS rebinding) is refused.
 */
export const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as unknown as LookupAddress[];
    const bad = list.find((a) => isBlockedIp(a.address));
    if (bad || !list.length) return callback(Object.assign(new Error("non-public address"), { code: "EUNSAFE" }), "", 0);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

export const nodeHttpGet: HttpGet = (url, { timeoutMs, maxBytes }) =>
  new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.get(
      url,
      {
        lookup: safeLookup,
        timeout: timeoutMs,
        headers: { "User-Agent": "VENTRA-research/0.2", Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          if (size >= maxBytes) return;
          chunks.push(c);
          size += c.length;
          if (size >= maxBytes) res.destroy(); // enough: stop downloading
        });
        const done = () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : v])),
            body: Buffer.concat(chunks).subarray(0, maxBytes),
          });
        res.on("end", done);
        res.on("close", done);
        res.on("error", (e) => (size ? done() : reject(e)));
      },
    );
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
  });

/** Public pages only. Every hop (including redirects) is validated; the connection itself is pinned to public addresses. */
export class SafeFetcher {
  constructor(
    private readonly timeoutMs = 10_000,
    private readonly maxBytes = 2_000_000,
    private readonly get: HttpGet = nodeHttpGet,
    private readonly resolver: Resolver = systemResolver,
    private readonly maxRedirects = 3,
  ) {}

  async fetch(url: string): Promise<FetchedPage> {
    let cur = url;
    for (let hop = 0; hop <= this.maxRedirects; hop++) {
      try {
        await validatePublicUrl(cur, this.resolver);
      } catch (e) {
        if (e instanceof UnsafeUrl) throw new FetchError(`URL not allowed: ${e.message}`);
        throw e;
      }
      let r: RawResponse;
      try {
        r = await this.get(new URL(cur), { timeoutMs: this.timeoutMs, maxBytes: this.maxBytes });
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === "EUNSAFE") throw new FetchError("URL not allowed: URL resolves to a non-public address");
        throw new FetchError(`fetch failed (${code ?? (e as Error).name})`);
      }
      if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
        cur = new URL(r.headers.location, cur).toString();
        continue;
      }
      if (r.status >= 400) throw new FetchError(`page not accessible (HTTP ${r.status}); a screenshot is needed`);
      const ctype = r.headers["content-type"] ?? "";
      if (!ctype.includes("html") && !ctype.includes("text/plain")) throw new FetchError("unsupported content type");
      const parsed = parseHtml(r.body.toString("utf8"));
      const sd = structuredData(parsed.meta, parsed.ld);
      if (parsed.text.length < 80 && !(sd.name && (sd.price || sd.rating))) {
        throw new FetchError("page has too little readable text (login wall or dynamic page); a screenshot is needed");
      }
      const st = structuredText(sd);
      return { url: cur, title: parsed.title, text: st ? `${st} ${parsed.text}`.trim() : parsed.text, structured: sd, via: "direct" };
    }
    throw new FetchError("too many redirects");
  }
}
