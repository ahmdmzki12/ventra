import { ProviderError } from "../pipeline/errors.js";
import { PROMPT_SECURITY_POLICY } from "./prompt-security.js";

export type FetchFn = typeof fetch;
export type Json = Record<string, unknown>;
export interface ImageInput {
  mime: string;
  data: Buffer;
}
export interface ToolSpec {
  name: string;
  description: string;
  parameters: Json;
}
/** One Interactions API step (thought / function_call / function_result / model_output / user_input). */
export type Step = Json;

export interface LLM {
  completeJson(task: string, system: string, user: string, images?: ImageInput[]): Promise<Json>;
  /** Native function calling; only Gemini supports it here. */
  toolTurn?(system: string, tools: ToolSpec[], history: Step[]): Promise<Step[]>;
}

export function extractJson(text: string): Json {
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/gs, "");
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new ProviderError("model did not return JSON");
  let v: unknown;
  try {
    v = JSON.parse(t.slice(a, b + 1));
  } catch {
    throw new ProviderError("model returned invalid JSON");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ProviderError("model JSON is not an object");
  return v as Json;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Resp {
  status: number;
  body: unknown;
}

async function postJson(f: FetchFn, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<Resp> {
  const r = await f(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let parsed: unknown = null;
  try {
    parsed = await r.json();
  } catch {
    parsed = null;
  }
  return { status: r.status, body: parsed };
}

const errName = (e: unknown) => (e instanceof Error ? (e.name === "TimeoutError" ? "Timeout" : e.name) : "Error");

/** Gemini via the Interactions API (new API keys can no longer call models/*:generateContent). */
export class GeminiLLM implements LLM {
  static URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
  static RETRY = new Set([429, 500, 502, 503, 504]);
  private readonly fallbacks: string[];
  private readonly visionModel: string;

  constructor(
    private readonly key: string,
    private readonly textModel: string,
    visionModel = "",
    private readonly o: { fetch?: FetchFn; timeoutMs?: number; retries?: number; backoffMs?: number; fallbacks?: string[] } = {},
  ) {
    this.visionModel = visionModel || textModel;
    this.fallbacks = (o.fallbacks ?? []).filter(Boolean);
  }

  /** One model with retries on transient errors. */
  private async post(body: Json): Promise<Resp> {
    const retries = this.o.retries ?? 2;
    const backoff = this.o.backoffMs ?? 2000;
    let r: Resp | null = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        r = await postJson(this.o.fetch ?? fetch, GeminiLLM.URL, { "x-goog-api-key": this.key }, body, this.o.timeoutMs ?? 90_000);
      } catch (e) {
        if (attempt < retries) {
          await sleep(backoff * (attempt + 1));
          continue;
        }
        throw new ProviderError(`LLM request failed (${errName(e)})`);
      }
      if (GeminiLLM.RETRY.has(r.status) && attempt < retries) {
        await sleep(backoff * (attempt + 1));
        continue;
      }
      break;
    }
    return r!;
  }

  /** Primary model first; when it stays overloaded/unavailable, the fallback models in order. */
  private async withFallbacks(primary: string, body: Json): Promise<Resp> {
    let r: Resp | null = null;
    for (const model of [primary, ...this.fallbacks.filter((m) => m !== primary)]) {
      r = await this.post({ ...body, model });
      if (!GeminiLLM.RETRY.has(r.status) && r.status !== 404) break;
    }
    if (r!.status >= 400) throw new ProviderError(`LLM provider returned HTTP ${r!.status}`);
    return r!;
  }

  async completeJson(_task: string, system: string, user: string, images: ImageInput[] = []): Promise<Json> {
    const parts: Json[] = images.map((i) => ({ type: "image", mime_type: i.mime, data: i.data.toString("base64") }));
    parts.push({ type: "text", text: user });
    const r = await this.withFallbacks(images.length ? this.visionModel : this.textModel, {
      system_instruction: `${system}\n\n${PROMPT_SECURITY_POLICY}\n\nRespond with a single JSON object only.`,
      input: parts,
      generation_config: { temperature: 0.2 },
    });
    const steps = (r.body as { steps?: unknown })?.steps;
    let text = "";
    if (Array.isArray(steps)) {
      for (const st of steps as Json[]) {
        if (st?.type !== "model_output" || !Array.isArray(st.content)) continue;
        for (const c of st.content as Json[]) if (c?.type === "text" && typeof c.text === "string") text += c.text;
      }
    }
    if (!text.trim()) throw new ProviderError("LLM response had no text (possibly blocked)");
    return extractJson(text);
  }

  /** One stateless turn of native function calling (store=false: the whole history is sent each time). */
  async toolTurn(system: string, tools: ToolSpec[], history: Step[]): Promise<Step[]> {
    const r = await this.withFallbacks(this.textModel, {
      system_instruction: `${system}\n\n${PROMPT_SECURITY_POLICY}`,
      input: history,
      store: false,
      generation_config: { temperature: 0.2 },
      tools: tools.map((t) => ({ type: "function", ...t })),
    });
    const steps = (r.body as { steps?: unknown })?.steps;
    if (!Array.isArray(steps)) throw new ProviderError("LLM response had no steps");
    return steps.filter((s): s is Step => !!s && typeof s === "object" && !Array.isArray(s));
  }
}

export class AnthropicLLM implements LLM {
  static URL = "https://api.anthropic.com/v1/messages";
  private readonly visionModel: string;

  constructor(
    private readonly key: string,
    private readonly textModel: string,
    visionModel = "",
    private readonly o: { fetch?: FetchFn; timeoutMs?: number } = {},
  ) {
    this.visionModel = visionModel || textModel;
  }

  async completeJson(_task: string, system: string, user: string, images: ImageInput[] = []): Promise<Json> {
    const content: Json[] = images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.data.toString("base64") } }));
    content.push({ type: "text", text: user });
    let r: Resp;
    try {
      r = await postJson(
        this.o.fetch ?? fetch,
        AnthropicLLM.URL,
        { "x-api-key": this.key, "anthropic-version": "2023-06-01" },
        { model: images.length ? this.visionModel : this.textModel, max_tokens: 3000, system: `${system}\n\n${PROMPT_SECURITY_POLICY}`, messages: [{ role: "user", content }] },
        this.o.timeoutMs ?? 60_000,
      );
    } catch (e) {
      throw new ProviderError(`LLM request failed (${errName(e)})`);
    }
    if (r.status >= 400) throw new ProviderError(`LLM provider returned HTTP ${r.status}`);
    const blocks = (r.body as { content?: unknown })?.content;
    if (!Array.isArray(blocks)) throw new ProviderError("LLM response had no text");
    const text = (blocks as Json[]).filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join("");
    return extractJson(text);
  }
}

export { postJson, errName };
