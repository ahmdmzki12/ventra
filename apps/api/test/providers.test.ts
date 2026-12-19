import { describe, expect, it } from "vitest";
import { checkUrlSyntax, isBlockedIp, UnsafeUrl, validatePublicUrl } from "../src/lib/safe-url.js";
import { FetchError, ProviderError } from "../src/pipeline/errors.js";
import { ALLOWED, InvalidTransition, S, transition } from "../src/pipeline/state.js";
import {
  AnthropicLLM,
  BraveSearch,
  cleanMarkdown,
  extractJson,
  GeminiLLM,
  htmlToText,
  SafeFetcher,
  TavilyReader,
  TavilySearch,
  type HttpGet,
  type RawResponse,
} from "../src/providers/index.js";

type Call = { url: string; headers: Record<string, string>; body: any };

/** A fetch stand-in that records requests and answers with handler(call). */
function fakeFetch(handler: (c: Call) => { status?: number; json?: unknown; text?: string }) {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit = {}) => {
    const c: Call = { url: String(url), headers: (init.headers ?? {}) as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : null };
    calls.push(c);
    const r = handler(c);
    const body = r.json !== undefined ? JSON.stringify(r.json) : (r.text ?? "");
    return new Response(body, { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const out = (text: string) => ({ json: { steps: [{ type: "thought", signature: "x" }, { type: "model_output", content: [{ type: "text", text }] }] } });

describe("extractJson", () => {
  it("handles fences and noise", () => {
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here: {"a": {"b": 2}} done')).toEqual({ a: { b: 2 } });
    expect(() => extractJson("no json here")).toThrow(ProviderError);
    expect(() => extractJson("{bad json}")).toThrow(ProviderError);
  });
});

describe("GeminiLLM", () => {
  it("sends the Interactions API shape and never leaks the key in errors", async () => {
    const { f, calls } = fakeFetch(() => out('```json\n{"ok": true}\n```'));
    const llm = new GeminiLLM("KEY123", "text-m", "vision-m", { fetch: f });
    expect(await llm.completeJson("t", "sys", "usr", [{ mime: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }])).toEqual({ ok: true });
    const c = calls[0]!;
    expect(c.url.endsWith("/v1beta/interactions")).toBe(true);
    expect(c.url).not.toContain("KEY123");
    expect(c.headers["x-goog-api-key"]).toBe("KEY123");
    expect(c.body.model).toBe("vision-m");
    expect(c.body.system_instruction.startsWith("sys")).toBe(true);
    expect(c.body.input[0]).toEqual({ type: "image", mime_type: "image/png", data: "iVBORw==" });
    expect(c.body.input.at(-1)).toEqual({ type: "text", text: "usr" });

    const bad = fakeFetch(() => ({ status: 429, text: "KEY123 quota" }));
    const err = await new GeminiLLM("KEY123", "m", "", { fetch: bad.f, retries: 1, backoffMs: 0 }).completeJson("t", "s", "u").catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.message).not.toContain("KEY123");
    expect(err.message).toContain("429");
    expect(bad.calls).toHaveLength(2);
  });

  it("retries a transient overload, then succeeds", async () => {
    let n = 0;
    const { f } = fakeFetch(() => (n++ === 0 ? { status: 503, json: { error: { code: "service_unavailable" } } } : out('{"a": 1}')));
    expect(await new GeminiLLM("k", "m", "", { fetch: f, backoffMs: 0 }).completeJson("t", "s", "u")).toEqual({ a: 1 });
  });

  it("treats a blocked response as a provider error", async () => {
    const { f } = fakeFetch(() => ({ json: { status: "failed", steps: [] } }));
    await expect(new GeminiLLM("k", "m", "", { fetch: f }).completeJson("t", "s", "u")).rejects.toBeInstanceOf(ProviderError);
  });

  it("falls back to the next model when the primary stays overloaded", async () => {
    const seen: string[] = [];
    const { f } = fakeFetch((c) => {
      seen.push(c.body.model);
      return c.body.model === "busy-m" ? { status: 503, json: {} } : out('{"ok": 1}');
    });
    const llm = new GeminiLLM("k", "busy-m", "", { fetch: f, retries: 1, backoffMs: 0, fallbacks: ["busy-m", "spare-m"] });
    expect(await llm.completeJson("t", "s", "u")).toEqual({ ok: 1 });
    expect(seen).toEqual(["busy-m", "busy-m", "spare-m"]); // primary retried, then the spare (duplicates skipped)
    const bad = fakeFetch(() => ({ status: 503 }));
    await expect(new GeminiLLM("k", "busy-m", "", { fetch: bad.f, retries: 0 }).completeJson("t", "s", "u")).rejects.toBeInstanceOf(ProviderError);
  });

  it("tool turns send the tools and the whole history without storing it", async () => {
    const { f, calls } = fakeFetch(() => ({ json: { steps: [{ type: "function_call", name: "search", arguments: { q: "x" }, id: "c1" }, "junk"] } }));
    const steps = await new GeminiLLM("k", "m", "", { fetch: f }).toolTurn("sys", [{ name: "search", description: "d", parameters: { type: "object" } }], [
      { type: "user_input", content: [{ type: "text", text: "hi" }] },
    ]);
    expect(steps).toEqual([{ type: "function_call", name: "search", arguments: { q: "x" }, id: "c1" }]);
    expect(calls[0]!.body.store).toBe(false);
    expect(calls[0]!.body.tools[0]).toEqual({ type: "function", name: "search", description: "d", parameters: { type: "object" } });
  });
});

describe("other providers", () => {
  it("Anthropic request shape", async () => {
    const { f, calls } = fakeFetch(() => ({ json: { content: [{ type: "text", text: '{"x": 1}' }] } }));
    expect(await new AnthropicLLM("K", "m", "", { fetch: f }).completeJson("t", "s", "u")).toEqual({ x: 1 });
    expect(calls[0]!.headers["x-api-key"]).toBe("K");
  });

  it("Tavily and Brave parsing", async () => {
    const t = fakeFetch(() => ({ json: { results: [{ url: "https://a.com", title: "A", content: "snip" }, { title: "no url" }] } }));
    const r = await new TavilySearch("K", { fetch: t.f }).search("q", { country: "indonesia", includeDomains: ["a.com"], depth: "advanced" });
    expect(r.map((x) => [x.url, x.snippet])).toEqual([["https://a.com", "snip"]]);
    expect(t.calls[0]!.body).toMatchObject({ country: "indonesia", include_domains: ["a.com"], search_depth: "advanced" });
    expect(t.calls[0]!.headers.Authorization).toBe("Bearer K");
    const b = fakeFetch(() => ({ json: { web: { results: [{ url: "https://b.com", title: "B", description: "d" }] } } }));
    expect((await new BraveSearch("K", { fetch: b.f }).search("q", { includeDomains: ["x.com"] }))[0]!.snippet).toBe("d");
    expect(decodeURIComponent(b.calls[0]!.url)).toContain("site:x.com");
    const e = fakeFetch(() => ({ status: 500 }));
    await expect(new TavilySearch("K", { fetch: e.f }).search("q")).rejects.toBeInstanceOf(ProviderError);
  });

  it("Tavily reader matches echoed URLs loosely and refuses private ones", async () => {
    const long = "Harga Rp 9.999.000 ".repeat(10);
    const { f, calls } = fakeFetch(() => ({ json: { results: [{ url: "https://www.shop.com/p/", raw_content: `![img](x.png) ${long}` }] } }));
    const res = async (h: string) => (h === "evil.local" ? ["10.0.0.1"] : ["93.184.216.34"]);
    const r = new TavilyReader("K", { fetch: f, resolver: res });
    const many = await r.readMany(["https://shop.com/p", "http://evil.local/x"]);
    expect((many.get("https://shop.com/p") as any).text).toContain("9.999.000");
    expect((many.get("https://shop.com/p") as any).text).not.toContain("img");
    expect(many.get("http://evil.local/x")).toBeInstanceOf(FetchError);
    expect(calls[0]!.body.urls).toEqual(["https://shop.com/p"]); // the private URL was never sent
    await expect(r.read("http://evil.local/x")).rejects.toBeInstanceOf(FetchError);
  });

  it("cleanMarkdown keeps only readable words", () => {
    expect(cleanMarkdown("![a](b.png) [Toko](https://t.co/x) **Rp 10.000** https://x.y/z %20abc undefined")).toBe("Toko Rp 10.000");
  });
});

describe("html", () => {
  it("drops scripts", () => {
    expect(htmlToText("<html><head><title>x</title></head><body><script>evil()</script><p>Harga Rp 10.000.000</p></body></html>")).toBe("Harga Rp 10.000.000");
  });
});

const BODY = `<html><title>Toko</title><body>${"<p>iPhone 13 128GB Rp 9.999.000 garansi resmi, stok tersedia.</p>".repeat(5)}</body></html>`;
const pub = async () => ["93.184.216.34"];
const html = (body: string, status = 200, headers: Record<string, string> = { "content-type": "text/html" }): RawResponse => ({ status, headers, body: Buffer.from(body) });
const getter = (h: (u: URL) => RawResponse): { get: HttpGet; urls: string[] } => {
  const urls: string[] = [];
  return { get: async (u) => (urls.push(u.toString()), h(u)), urls };
};

describe("SafeFetcher", () => {
  it("reads text and title", async () => {
    const p = await new SafeFetcher(1000, 2_000_000, getter(() => html(BODY)).get, pub).fetch("https://shop.example.com/x");
    expect(p.title).toBe("Toko");
    expect(p.text).toContain("9.999.000");
  });

  it("reads schema.org product data as text", async () => {
    const ld = JSON.stringify({ "@type": "Product", name: "iPhone 13", offers: { price: "9999000", priceCurrency: "IDR", seller: { name: "Toko A" } }, aggregateRating: { ratingValue: "4.9", ratingCount: "120" } });
    const p = await new SafeFetcher(1000, 2_000_000, getter(() => html(`<html><script type="application/ld+json">${ld}</script><body>x</body></html>`)).get, pub).fetch("https://s.com/p");
    expect(p.structured).toMatchObject({ name: "iPhone 13", price: "9999000", seller: "Toko A", rating: "4.9", rating_count: "120" });
    expect(p.text).toContain("Harga: Rp 9999000");
  });

  it("blocks private addresses and validates every redirect again", async () => {
    await expect(new SafeFetcher(1000, 2_000_000, getter(() => html(BODY)).get, async () => ["10.0.0.1"]).fetch("https://internal.example/x")).rejects.toBeInstanceOf(FetchError);
    const res = async (h: string) => (h === "evil.internal" ? ["127.0.0.1"] : ["93.184.216.34"]);
    const g = getter((u) => (u.hostname === "ok.example.com" ? html("", 302, { location: "http://evil.internal/admin" }) : html(BODY)));
    await expect(new SafeFetcher(1000, 2_000_000, g.get, res).fetch("https://ok.example.com/")).rejects.toThrow(/not allowed/);
    expect(g.urls).toEqual(["https://ok.example.com/"]); // the internal address was never requested
  });

  it("refuses login walls, errors and other content types", async () => {
    const f = (r: RawResponse) => new SafeFetcher(1000, 2_000_000, getter(() => r).get, pub).fetch("https://x.example.com");
    await expect(f(html("", 403))).rejects.toBeInstanceOf(FetchError);
    await expect(f(html("<html>Log in</html>"))).rejects.toBeInstanceOf(FetchError);
    await expect(f(html("x", 200, { "content-type": "application/pdf" }))).rejects.toBeInstanceOf(FetchError);
  });

  it("refuses a connection that resolves to a private address at connect time (DNS rebinding)", async () => {
    // validation sees a public address; the real connection (node http + safeLookup) resolves localhost -> refused
    const err = await new SafeFetcher(2000, 2_000_000, undefined, pub).fetch("http://localhost:9/x").catch((e) => e);
    expect(err).toBeInstanceOf(FetchError);
    expect(err.message).toContain("non-public");
  });
});

describe("safe URLs", () => {
  it.each(["ftp://a.com", "file:///etc/passwd", "javascript:alert(1)", "http://", "http://u:p@a.com"])("bad syntax %s", (u) => {
    expect(() => checkUrlSyntax(u)).toThrow(UnsafeUrl);
  });
  it.each(["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "172.16.0.9", "0.0.0.0", "::1", "::ffff:127.0.0.1", "fe80::1", "fc00::1", "100.64.0.1"])(
    "blocks %s",
    async (ip) => {
      expect(isBlockedIp(ip)).toBe(true);
      await expect(validatePublicUrl("https://example.com/x", async () => [ip])).rejects.toBeInstanceOf(UnsafeUrl);
    },
  );
  it("allows public addresses, blocks a private one among several, and literal IPs", async () => {
    expect(await validatePublicUrl("https://example.com/x", pub)).toEqual(["93.184.216.34"]);
    await expect(validatePublicUrl("https://example.com", async () => ["93.184.216.34", "10.0.0.1"])).rejects.toBeInstanceOf(UnsafeUrl);
    await expect(validatePublicUrl("http://[::1]/x", pub)).rejects.toBeInstanceOf(UnsafeUrl);
    await expect(validatePublicUrl("http://169.254.169.254/latest", pub)).rejects.toBeInstanceOf(UnsafeUrl);
  });
});

describe("mission state machine", () => {
  it("happy path", () => {
    let s: (typeof S)[keyof typeof S] = S.DRAFT;
    for (const n of [S.PLANNING, S.RUNNING, S.VALIDATING, S.COMPLETED]) s = transition(s, n);
    expect(s).toBe(S.COMPLETED);
  });
  it.each([S.COMPLETED, S.FAILED, S.CANCELLED])("terminal %s has no exit", (t) => {
    expect(ALLOWED[t]).toEqual([]);
    expect(() => transition(t, S.RUNNING)).toThrow(InvalidTransition);
  });
  it("cannot skip validation; waiting for input can resume", () => {
    expect(() => transition(S.RUNNING, S.COMPLETED)).toThrow(InvalidTransition);
    expect(transition(S.WAITING_FOR_INPUT, S.RUNNING)).toBe(S.RUNNING);
  });
});
