/** Shared fixtures for the Smart Purchase / Business Starter pipeline tests (ports of the Python conftest + test_pipeline). */
import { expect } from "vitest";
import { ProviderError } from "../src/pipeline/errors.js";
import type { ImageInput, Json, LLM, Reader, Search, Step, ToolSpec } from "../src/providers/index.js";
import { FakeFetcher, FakeLLM, fakeProviders, items } from "./fakes.js";
import { jpegPlain } from "./fixtures/images.js";
import { makeApp, register, type TestApp } from "./helpers.js";

export type Hdr = Record<string, string>;
type R = [string, string, string][];

/** Requests with a Bearer header only (no cookies), like the Python tests. */
export const call = (t: TestApp, method: "GET" | "POST", url: string, hdr: Hdr, json?: unknown) => t.client.req(method, url, { json, headers: hdr, noCookies: true });

export async function smartApp(
  llm: LLM | null,
  search: Search | null,
  o: { fetcher?: FakeFetcher; reader?: Reader | null; env?: Record<string, string> } = {},
): Promise<{ t: TestApp; h: Hdr }> {
  const t = await makeApp(o.env ?? {}, { providers: fakeProviders({ llm, search, fetcher: o.fetcher, reader: o.reader ?? null }) });
  return { t, h: await register(t) };
}

export async function mkUpload(t: TestApp, h: Hdr): Promise<string> {
  const r = await t.client.req("POST", "/api/v1/uploads", { body: jpegPlain, headers: { ...h, "content-type": "image/jpeg" }, noCookies: true });
  expect(r.status, r.text).toBe(201);
  return r.body.upload_id;
}

/** Creates a mission, runs it to the end on the queue, returns its id and final state. */
export async function runMission(t: TestApp, h: Hdr, type: string, input: Json): Promise<{ mid: string; m: any }> {
  const c = await call(t, "POST", "/api/v1/missions", h, { type, input });
  expect(c.status, c.text).toBe(201);
  const mid = c.body.id as string;
  const r = await call(t, "POST", `/api/v1/missions/${mid}/run`, h);
  expect(r.status, r.text).toBe(202);
  await t.s.queue.idle();
  return { mid, m: (await call(t, "GET", `/api/v1/missions/${mid}`, h)).body };
}

export async function getMission(t: TestApp, h: Hdr, mid: string) {
  return (await call(t, "GET", `/api/v1/missions/${mid}`, h)).body;
}

/** The report of a completed mission; the validator must have accepted it. */
export async function report(t: TestApp, h: Hdr, mid: string): Promise<any> {
  const rep = await call(t, "GET", `/api/v1/missions/${mid}/report`, h);
  expect(rep.status, rep.text).toBe(200);
  expect(rep.body.validation.ok, JSON.stringify(rep.body.validation)).toBe(true);
  return rep.body.report;
}

export async function events(t: TestApp, h: Hdr, mid: string): Promise<{ type: string; payload: any }[]> {
  return (await call(t, "GET", `/api/v1/missions/${mid}/events`, h)).body.events;
}

// ---- test_pipeline: iPhone listing with a scam report --------------------------------------------------------------
export const SP_SEARCH: [string, R][] = [
  [
    "iphone 13 128gb",
    [
      ["https://shopa.example.com/iphone13", "iPhone 13 128GB TokoA", "iPhone 13 128GB baru garansi resmi Rp 11.500.000 stok tersedia"],
      ["https://shopb.example.org/p/1", "iPhone 13 128GB TokoB", "Jual iPhone 13 128GB new segel harga Rp 11.900.000"],
      ["https://shopc.example.net/x", "iPhone 13 128GB TokoC", "iPhone 13 128GB baru Rp 11.200.000 garansi toko"],
    ],
  ],
  [
    "toko murah123",
    [
      ["https://forum.example.com/t/1", "Laporan Toko Murah123", "Pembeli melaporkan Toko Murah123 tidak mengirim barang setelah transfer"],
      ["https://review.example.org/r", "Toko Murah123 review", "Ulasan: Toko Murah123 tidak mengirim barang setelah transfer"],
    ],
  ],
  [
    "tokoa",
    [
      ["https://reviews.example.com/tokoa", "TokoA profil", "TokoA toko elektronik, ulasan konsisten"],
      ["https://market.example.com/tokoa", "TokoA di marketplace", "TokoA memakai pembayaran terlindungi platform"],
    ],
  ],
];

const IPHONE = { brand: "Apple", model: "iPhone 13", storage: "128GB", condition: "new" };

export function spLlm(): FakeLLM {
  const listing = () => ({
    product: { ...IPHONE, category: "phone" },
    price: { amount: 6000000, text_as_seen: "Rp 6.000.000" },
    seller: { display_name: "Toko Murah123", claims: ["100% amanah"] },
    payment_requested: "bank_transfer",
    urgency_language: ["Cepat transfer, stok terakhir!"],
    readable: true,
    warranty_return_claims: [],
  });
  const offers = (user: string) => {
    const out: Json[] = [];
    for (const it of items(user)) {
      const m = /Rp ([\d.]+)/.exec(String(it.text));
      if (!m) continue;
      const key = /\/\/(shop[abc])/.exec(String(it.url))![1]!;
      const merchant = ({ shopa: "TokoA", shopb: "TokoB", shopc: "TokoC" } as Record<string, string>)[key];
      out.push({ evidence_id: it.id, merchant, price: m[1], shipping_cost: null, availability: "unknown", product: { ...IPHONE } });
    }
    out.push({ evidence_id: out[0]!.evidence_id, merchant: "Fabricated", price: 7777777, product: { ...IPHONE } });
    return { offers: out };
  };
  const trust = (user: string) => {
    const name = /Seller name: (.*)/.exec(user)![1];
    const ids = items(user).map((i) => i.id);
    if (name === "Toko Murah123") {
      return {
        seller_identity: { resolved: true, same_entity_evidence_ids: ids },
        indicators: [{ code: "independent_scam_reports", evidence_ids: ids, explanation: "Pembeli melaporkan barang tidak dikirim." }],
        payment_protection_documented: null,
      };
    }
    return {
      seller_identity: { resolved: true, same_entity_evidence_ids: ids },
      indicators: [{ code: "established_store_presence", evidence_ids: ids, explanation: "Ini penjual terverifikasi dan dijamin aman." }],
      payment_protection_documented: true,
      payment_protection_evidence_ids: ids,
    };
  };
  return new FakeLLM({
    listing,
    offers,
    trust,
    summary: { summary: "Penawaran awal berisiko tinggi. Ditemukan tiga alternatif. Pilih TokoA dengan bukti terbaik." },
  });
}

// ---- test_smart_compare: sandal listing, a cheaper store, an official store, and off-topic results -----------------
export const RESULTS: R = [
  [
    "https://www.tokopedia.com/tokosandal/eiger-kinabalu-42",
    "Sandal Eiger Kinabalu 42 - Toko Sandal Jaya",
    "Sandal gunung Eiger Kinabalu ukuran 42 Rp 920.000 Rating 4.9 (1,2rb ulasan) 3rb+ terjual",
  ],
  [
    "https://www.tokopedia.com/eiger-official/eiger-kinabalu-42",
    "Sandal Eiger Kinabalu 42 - Eiger Official Store",
    "Eiger Official Store. Sandal gunung Eiger Kinabalu 42 Rp 1.150.000 Rating 4.9 (3rb ulasan) 5rb+ terjual Garansi resmi 1 tahun",
  ],
  ["https://heromoto.co.uk/bikes", "Hero Motorcycles UK", "Hero Xpulse 200 motorcycle £1,799 finance available"],
  ["https://motor.example.co.id/hero", "Hero Xpulse sepeda motor", "Jual sepeda motor Hero Xpulse Rp 30.000.000"],
];

export const sandalListing = (): Json => ({
  product: { name: "Sandal Eiger Kinabalu 42", type: "sandal", brand: "Eiger", model: "Kinabalu", variant: "42", condition: "new", category: "generic" },
  search_query: "sandal Eiger Kinabalu 42",
  price: { amount: 1000000, text_as_seen: "Rp 1.000.000" },
  seller: { display_name: "Sandal Murah Kita", claims: [] },
  payment_requested: "marketplace_checkout",
  urgency_language: [],
  readable: true,
  warranty_return_claims: [],
});

export function sandalLlm(): FakeLLM {
  const offers = (user: string) => {
    const out: Json[] = [];
    for (const it of items(user)) {
      const t = String(it.text);
      const m = /Rp ([\d.]+)/.exec(t) ?? /£([\d,]+)/.exec(t);
      const kind = /motor/i.test(t) ? "sepeda motor" : "sandal";
      const row: Json = {
        evidence_id: it.id,
        merchant: String(it.title).split(" - ").at(-1),
        price: m![1],
        availability: "unknown",
        product: { type: kind, brand: t.includes("Eiger") ? "Eiger" : "Hero", model: t.includes("Kinabalu") ? "Kinabalu" : "Xpulse 200", condition: "new" },
      };
      for (const [key, pat] of [
        ["store_rating_text", /Rating ([\d.]+)/],
        ["rating_count_text", /\(([^)]*ulasan)\)/],
        ["sold_text", /(\S+ terjual)/],
      ] as const) {
        row[key] = pat.exec(t)?.[1] ?? null;
      }
      row.store_label_text = t.includes("Official Store") ? "Official Store" : null;
      row.warranty_return_claims = t.includes("Garansi resmi") ? ["Garansi resmi 1 tahun"] : [];
      out.push(row);
    }
    return { offers: out };
  };
  return new FakeLLM({
    listing: () => sandalListing(),
    offers,
    summary: { summary: "Penjual awal belum cukup dikenal. Ditemukan toko lain yang lebih murah dan toko resmi yang sedikit lebih mahal." },
  });
}

// ---- test_agent: a scripted function-calling model ------------------------------------------------------------------
export const fc = (i: number, name: string, args: Json = {}): Step => ({
  type: "function_call",
  id: `c${i}`,
  name,
  arguments: { alasan: `alasan ${name}`, ...args },
});

/** The sandal FakeLLM plus a scripted function-calling model; records the history it was sent on every turn. */
export class ToolLLM implements LLM {
  base = sandalLlm();
  turns: Step[][] = [];
  constructor(
    public script: Step[][],
    public failAt: number | null = null,
  ) {}

  completeJson(task: string, system: string, user: string, images?: ImageInput[]) {
    return this.base.completeJson(task, system, user, images);
  }

  async toolTurn(_system: string, _tools: ToolSpec[], history: Step[]): Promise<Step[]> {
    const n = this.turns.length;
    this.turns.push(structuredClone(history));
    if (n === this.failAt) throw new ProviderError("LLM provider returned HTTP 503");
    return [{ type: "thought" }, ...(this.script[n] ?? [])];
  }
}
