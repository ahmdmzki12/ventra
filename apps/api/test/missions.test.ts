import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { NeedInput } from "../src/pipeline/errors.js";
import type { Pipeline, Pipelines } from "../src/pipeline/runner.js";
import { BS_DISCLAIMER, DISCLAIMER } from "../src/pipeline/validator.js";
import { FakeLLM, FakeSearch, fakeProviders } from "./fakes.js";
import { jpegPlain } from "./fixtures/images.js";
import { makeApp, register, useTestDb, type TestApp } from "./helpers.js";

const db = useTestDb();

const search = () => new FakeSearch([["kopi", [["https://data.example.com/kopi", "Harga kopi", "Rp 25.000 per gelas"]]]]);

/** A tiny business_starter pipeline: one search, one cited claim. */
const okPipeline: Pipeline = async (ctx) => {
  const evs = await ctx.task("research", "Riset pasar", () => ctx.search("kopi susu"));
  return {
    report: {
      type: "business_starter",
      summary: "Ringkasan",
      sections: [{ n: 1, title: "Pasar", claims: [{ kind: "fact", text: "Harga kopi sekitar Rp 25.000.", evidence_ids: [evs[0]!.evidence_id] }] }],
      disclaimer: BS_DISCLAIMER,
    },
    expectedSections: 1,
  };
};

/** Fails like a provider outage (the fake LLM has no handlers). */
const llmPipeline: Pipeline = async (ctx) => {
  await ctx.llmJson("extract", "s", "u");
  throw new Error("unreachable");
};

const smartReport = {
  type: "smart_purchase",
  summary: "Ringkasan",
  sections: [{ n: 1, title: "Produk", claims: [{ kind: "unknown", text: "Belum diketahui." }] }],
  risk: { status: "caution", evidence_ids: [] },
  offers: [{ offer_id: "o1", match_class: "identical", price: "9000000", shipping: "20000", total_cost: "9020000" }],
  simple: { product: { name: "iPhone 13", price: "9000000", platform: "Tokopedia" }, label: "Hati-hati", headline: "Periksa dulu", watch: ["ulasan sedikit"], tips: ["Bayar lewat checkout"] },
  comparison: { cheaper: [{ merchant: "Toko B", url: "https://tokob.example.com/p", total_cost: "8500000", diff_rp: "520000" }] },
  disclaimer: DISCLAIMER,
};

const pipelines: Pipelines = {
  business_starter: okPipeline,
  smart_purchase: async (ctx) => {
    await ctx.task("read", "Membaca", async () => null);
    return { report: structuredClone(smartReport), expectedSections: 1, title: "iPhone 13 128GB" };
  },
};

const BS = { type: "business_starter", input: { description: "Kedai kopi susu di Bandung" } };
const SP = { type: "smart_purchase", input: { url: "https://shop.example.com/iphone" } };

async function app(o: Partial<{ pipelines: Pipelines; providers: ReturnType<typeof fakeProviders>; env: Record<string, string> }> = {}) {
  return makeApp(o.env ?? {}, { providers: o.providers ?? fakeProviders({ search: search() }), pipelines: o.pipelines ?? pipelines });
}

/** Requests with a Bearer header only (no cookies), like the Python tests. */
const call = (t: TestApp, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, hdr: Record<string, string>, json?: unknown) =>
  t.client.req(method, url, { json, headers: hdr, noCookies: true });

async function create(t: TestApp, h: Record<string, string>, body: unknown = BS): Promise<string> {
  const r = await call(t, "POST", "/api/v1/missions", h, body);
  expect(r.status, r.text).toBe(201);
  return r.body.id;
}

async function runToEnd(t: TestApp, h: Record<string, string>, mid: string) {
  const r = await call(t, "POST", `/api/v1/missions/${mid}/run`, h);
  expect(r.status, r.text).toBe(202);
  await t.s.queue.idle();
  return (await call(t, "GET", `/api/v1/missions/${mid}`, h)).body;
}

async function setup() {
  const t = await app();
  return { t, h: await register(t) };
}

describe("missions API", () => {
  it("limits completed accounts to their selected feature and scopes mission history", async () => {
    const { t, h } = await setup();
    const selected = await call(t, "PATCH", "/api/v1/account/onboarding/goal", h, { goal: "smart" });
    expect(selected.status, selected.text).toBe(200);
    expect(selected.body.user).toMatchObject({ goal: "smart", onboarded: false });
    expect((await call(t, "POST", "/api/v1/missions", h, BS)).status).toBe(403);
    const onboard = await call(t, "POST", "/api/v1/account/onboarding", h, { goal: "smart" });
    expect(onboard.status, onboard.text).toBe(200);
    expect((await call(t, "POST", "/api/v1/account/onboarding", h, { goal: "both" })).status).toBe(403);
    expect((await call(t, "POST", "/api/v1/missions", h, SP)).status).toBe(201);
    expect((await call(t, "POST", "/api/v1/missions", h, BS)).status).toBe(403);
    const listed = await call(t, "GET", "/api/v1/missions", h);
    expect(listed.body.missions).toHaveLength(1);
    expect(listed.body.missions[0].type).toBe("smart_purchase");
  });

  it("runs a mission to a validated report with events and evidence", async () => {
    const { t, h } = await setup();
    const mid = await create(t, h);
    expect((await call(t, "GET", `/api/v1/missions/${mid}/report`, h)).status).toBe(404);
    const m = await runToEnd(t, h, mid);
    expect(m.status).toBe("completed");
    expect(m.started_at).toBeTruthy();
    const ev = (await call(t, "GET", `/api/v1/missions/${mid}/events`, h)).body.events;
    const types = ev.map((e: { type: string }) => e.type);
    expect(types).toEqual(["mission_created", "status_planning", "status_running", "task_started", "task_completed", "status_validating", "task_started", "task_completed", "status_completed"]);
    const after = (await call(t, "GET", `/api/v1/missions/${mid}/events?after=${ev[5].id}`, h)).body.events;
    expect(after).toHaveLength(3);
    const evidence = (await call(t, "GET", `/api/v1/missions/${mid}/evidence`, h)).body.evidence;
    expect(evidence).toMatchObject([{ evidence_id: "E1", source_url: "https://data.example.com/kopi", reliability_tier: "D_unverified" }]);
    const rep = (await call(t, "GET", `/api/v1/missions/${mid}/report`, h)).body;
    expect(rep.validation.ok).toBe(true);
    expect(rep.report.sections).toHaveLength(1);
    expect((await call(t, "POST", `/api/v1/missions/${mid}/run`, h)).status).toBe(409); // already finished
  });

  it("validates input", async () => {
    const { t, h } = await setup();
    const bad = async (body: unknown) => (await call(t, "POST", "/api/v1/missions", h, body)).status;
    expect(await bad({ type: "smart_purchase", input: {} })).toBe(422);
    expect(await bad({ type: "smart_purchase", input: { url: "file:///etc/passwd" } })).toBe(422);
    expect(await bad({ type: "business_starter", input: { description: "short" } })).toBe(422);
    expect(await bad({ type: "other", input: {} })).toBe(422);
    const r = await call(t, "POST", "/api/v1/missions", h, { type: "smart_purchase", input: { manual: { product: "iPhone", price: "Rp 11.400.000" } } });
    expect(r.status).toBe(201);
    expect(r.body.input.manual.price).toBe("11400000"); // read as rupiah, not as a decimal number
    const e = await call(t, "POST", "/api/v1/missions", h, { type: "smart_purchase", input: { manual: { product: "x", price: "murah" } } });
    expect(e.status).toBe(422);
    expect(e.body.error.details.errors[0].loc).toEqual(["manual", "price"]);
  });

  it("keeps users apart", async () => {
    const { t, h } = await setup();
    const b = await register(t, "bob@example.com");
    const up = await t.client.req("POST", "/api/v1/uploads", { body: jpegPlain, headers: { ...h, "content-type": "image/jpeg" }, noCookies: true });
    expect(up.status).toBe(201);
    const mid = await create(t, h, { type: "smart_purchase", input: { upload_ids: [up.body.upload_id] } });
    for (const p of ["", "/events", "/evidence", "/report", "/actions"]) expect((await call(t, "GET", `/api/v1/missions/${mid}${p}`, b)).status).toBe(404);
    for (const p of ["/run", "/cancel", "/retry", "/input"]) expect((await call(t, "POST", `/api/v1/missions/${mid}${p}`, b, {})).status).toBe(404);
    const r = await call(t, "POST", "/api/v1/missions", b, { type: "smart_purchase", input: { upload_ids: [up.body.upload_id] } });
    expect(r.status).toBe(422); // cannot attach someone else's upload
    expect((await call(t, "GET", "/api/v1/missions", b)).body.missions).toEqual([]);
  });

  it("cookie writes need the CSRF header; unverified accounts cannot create missions", async () => {
    const { t, h } = await setup();
    t.client.clearCookies();
    await t.client.post("/api/v1/auth/register", { email: "carol@example.com", password: "supersecret1" });
    expect((await t.client.post("/api/v1/missions", BS)).status).toBe(403);
    expect((await t.client.post("/api/v1/missions", BS, { "x-ventra": "1" })).body.error.code).toBe("EMAIL_UNVERIFIED");
  });

  it("cancel, then deleting account data removes missions", async () => {
    const { t, h } = await setup();
    const mid = await create(t, h, SP);
    expect((await call(t, "POST", `/api/v1/missions/${mid}/cancel`, h)).body.status).toBe("cancelled");
    expect((await call(t, "POST", `/api/v1/missions/${mid}/cancel`, h)).status).toBe(409);
    expect((await call(t, "DELETE", "/api/v1/account/data", h)).status).toBe(200);
    expect((await call(t, "GET", "/api/v1/missions", h)).body.missions).toEqual([]);
  });

  it("proposes follow-up actions after a smart purchase report; each is decided once", async () => {
    const { t, h } = await setup();
    const mid = await create(t, h, SP);
    const m = await runToEnd(t, h, mid);
    expect(m.status).toBe("completed");
    expect(m.input.title).toBe("iPhone 13 128GB");
    const acts = (await call(t, "GET", `/api/v1/missions/${mid}/actions`, h)).body.actions;
    expect(acts.map((a: { kind: string }) => a.kind)).toEqual(["email_summary", "seller_message", "open_cheaper"]);
    expect(acts[1].preview).toContain("Rp 9.000.000");
    expect(acts[1].preview).toContain("ulasan pembeli");
    expect(acts[1].url).toBe("https://shop.example.com/iphone");
    const a2 = await call(t, "POST", `/api/v1/missions/${mid}/actions/a2`, h, { decision: "approve" });
    expect(a2.body.action).toMatchObject({ status: "approved", result: { url: "https://shop.example.com/iphone" } });
    expect((await call(t, "POST", `/api/v1/missions/${mid}/actions/a2`, h, { decision: "reject" })).status).toBe(409);
    const before = t.mailer.outbox.length;
    const a1 = await call(t, "POST", `/api/v1/missions/${mid}/actions/a1`, h, { decision: "approve" });
    expect(a1.body.action).toMatchObject({ status: "approved", result: { sent_to: "alice@example.com" } });
    const mail = t.mailer.outbox.at(-1)!;
    expect(t.mailer.outbox.length).toBe(before + 1);
    expect(mail.text).toContain(`/missions/${mid}`);
    expect(mail.text).toContain("Toko B");
    expect((await call(t, "POST", `/api/v1/missions/${mid}/actions/a3`, h, { decision: "reject" })).body.action.status).toBe("rejected");
    expect((await call(t, "POST", `/api/v1/missions/${mid}/actions/zz`, h, { decision: "approve" })).status).toBe(404);
  });
});

describe("quota, providers and failures", () => {
  it("provider not configured: honest 503, no quota used, mission stays draft", async () => {
    const t = await app({ providers: fakeProviders({ llm: null, search: null }) });
    const h = await register(t);
    const mid = await create(t, h, SP);
    const r = await call(t, "POST", `/api/v1/missions/${mid}/run`, h);
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe("PROVIDER_NOT_CONFIGURED");
    expect((await call(t, "GET", "/api/v1/subscription", h)).body.used).toBe(0);
    expect((await call(t, "GET", `/api/v1/missions/${mid}`, h)).body.status).toBe("draft");
  });

  it("quota is enforced on start; failures are logged; retry is free", async () => {
    const t = await app({ pipelines: { business_starter: llmPipeline } });
    const h = await register(t);
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(await create(t, h));
    for (const mid of ids.slice(0, 5)) expect((await call(t, "POST", `/api/v1/missions/${mid}/run`, h)).status).toBe(202);
    const r = await call(t, "POST", `/api/v1/missions/${ids[5]}/run`, h);
    expect(r.status).toBe(429);
    expect(r.body.error.details.limit).toBe(5);
    await t.s.queue.idle();
    const sub = (await call(t, "GET", "/api/v1/subscription", h)).body;
    expect([sub.used, sub.remaining]).toEqual([5, 0]);
    const m = (await call(t, "GET", `/api/v1/missions/${ids[0]}`, h)).body;
    expect(m.status).toBe("failed");
    expect(m.failure_reason).toContain("no fake handler");
    expect((await call(t, "POST", `/api/v1/missions/${ids[0]}/run`, h)).status).toBe(409);
    const errs = await t.s.repo.listErrors();
    expect(errs.filter((e) => e.source === "provider")).toHaveLength(5);
    // retry a failed mission: no extra quota
    expect((await call(t, "POST", `/api/v1/missions/${ids[0]}/retry`, h)).status).toBe(202);
    await t.s.queue.idle();
    expect((await call(t, "GET", "/api/v1/subscription", h)).body.used).toBe(5);
    expect((await call(t, "POST", `/api/v1/missions/${ids[1]}/cancel`, h)).status).toBe(409); // failed is final
  });

  it("a report that fails validation is never shown", async () => {
    const bad: Pipeline = async () => ({ report: { type: "business_starter", sections: [{ n: 1, claims: [{ kind: "fact", text: "100% aman", evidence_ids: [] }] }] }, expectedSections: 1 });
    const t = await app({ pipelines: { business_starter: bad } });
    const h = await register(t);
    const mid = await create(t, h);
    const m = await runToEnd(t, h, mid);
    expect(m.status).toBe("failed");
    const r = await call(t, "GET", `/api/v1/missions/${mid}/report`, h);
    expect(r.status).toBe(404);
    expect(r.body.error.details.validation.ok).toBe(false);
    expect((await t.s.repo.listErrors())[0]!.source).toBe("validation");
  });

  it("waiting for input: the user answers, the mission resumes without using quota again", async () => {
    const ask: Pipeline = async (ctx) => {
      if (!ctx.m.input.capital) throw new NeedInput("Berapa modal Anda?", [{ name: "capital", label: "Modal (Rp)" }]);
      return okPipeline(ctx);
    };
    const t = await app({ pipelines: { business_starter: ask } });
    const h = await register(t);
    const mid = await create(t, h);
    const m = await runToEnd(t, h, mid);
    expect(m.status).toBe("waiting_for_input");
    expect(m.question).toEqual({ message: "Berapa modal Anda?", fields: [{ name: "capital", label: "Modal (Rp)" }] });
    expect((await call(t, "POST", `/api/v1/missions/${mid}/input`, h, { capital: "5000000", selling_price: "15000" })).status).toBe(202);
    await t.s.queue.idle();
    const done = (await call(t, "GET", `/api/v1/missions/${mid}`, h)).body;
    expect(done.status).toBe("completed");
    expect(done.input).toMatchObject({ capital: "5000000", assumptions: { selling_price: "15000" } });
    expect((await call(t, "GET", "/api/v1/subscription", h)).body.used).toBe(1);
    expect((await call(t, "POST", `/api/v1/missions/${mid}/input`, h, {})).status).toBe(409);
  });

  it("guests get one mission; a mission that failed on our side does not count", async () => {
    const t = await app({ pipelines: { business_starter: okPipeline, smart_purchase: llmPipeline } });
    const g = await t.client.post("/api/v1/auth/guest");
    const h = { authorization: `Bearer ${g.cookies.ventra_session}` };
    const failed = await create(t, h, SP);
    expect((await runToEnd(t, h, failed)).status).toBe("failed");
    const ok = await create(t, h);
    expect((await runToEnd(t, h, ok)).status).toBe("completed");
    const third = await create(t, h);
    const r = await call(t, "POST", `/api/v1/missions/${third}/run`, h);
    expect(r.status).toBe(429);
    expect(r.body.error.code).toBe("GUEST_LIMIT");
  });

  it("cancelling a running mission stops it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let entered!: () => void;
    const started = new Promise<void>((r) => (entered = r));
    const slow: Pipeline = async (ctx) => {
      entered();
      await gate;
      return okPipeline(ctx);
    };
    const t = await app({ pipelines: { business_starter: slow } });
    const h = await register(t);
    const mid = await create(t, h);
    expect((await call(t, "POST", `/api/v1/missions/${mid}/run`, h)).status).toBe(202);
    await started;
    expect((await call(t, "POST", `/api/v1/missions/${mid}/cancel`, h)).body.status).toBe("cancelled");
    release();
    await t.s.queue.idle();
    expect((await call(t, "GET", `/api/v1/missions/${mid}`, h)).body.status).toBe("cancelled");
    expect(await t.s.repo.getReport(mid)).toBeNull();
  });

  it("runs at most MISSION_CONCURRENCY missions at once", async () => {
    let now = 0;
    let peak = 0;
    const counting: Pipeline = async (ctx) => {
      peak = Math.max(peak, ++now);
      await new Promise((r) => setTimeout(r, 400));
      now--;
      return okPipeline(ctx);
    };
    const t = await app({ pipelines: { business_starter: counting }, env: { MISSION_CONCURRENCY: "2" } });
    const h = await register(t);
    const ids = [await create(t, h), await create(t, h), await create(t, h), await create(t, h)];
    for (const id of ids) expect((await call(t, "POST", `/api/v1/missions/${id}/run`, h)).status).toBe(202);
    await t.s.queue.idle();
    for (const id of ids) expect((await call(t, "GET", `/api/v1/missions/${id}`, h)).body.status).toBe("completed");
    expect(peak).toBe(2);
  });
});

describe("restart recovery", () => {
  async function orphan(t: TestApp, mid: string, attempts: number, leaseOwner: string | null, leaseUntil: Date | null) {
    await db.db().execute(
      sql`UPDATE missions SET status='running', started_at=UTC_TIMESTAMP(3), run_attempts=${attempts}, lease_owner=${leaseOwner}, lease_until=${leaseUntil} WHERE id=${mid}`,
    );
  }

  it("a mission left running by a dead process restarts from scratch; after 3 attempts it fails", async () => {
    const t = await app();
    const h = await register(t);
    const a = await create(t, h);
    const b = await create(t, h);
    const c = await create(t, h);
    await orphan(t, a, 1, "wrk_dead", new Date(Date.now() - 60_000)); // lease ran out
    await orphan(t, b, 3, "wrk_dead", null); // already tried 3 times
    await orphan(t, c, 1, "wrk_alive", new Date(Date.now() + 60_000)); // another live process holds it
    await t.s.queue.tick();
    await t.s.queue.idle();
    const ma = (await call(t, "GET", `/api/v1/missions/${a}`, h)).body;
    expect(ma.status).toBe("completed");
    const types = (await call(t, "GET", `/api/v1/missions/${a}/events`, h)).body.events.map((e: { type: string }) => e.type);
    expect(types).toContain("mission_restarted");
    expect((await t.s.repo.getMissionAny(a))!.runAttempts).toBe(2);
    const mb = (await call(t, "GET", `/api/v1/missions/${b}`, h)).body;
    expect(mb.status).toBe("failed");
    expect(mb.failure_reason).toContain("Server berhenti");
    expect((await call(t, "GET", `/api/v1/missions/${c}`, h)).body.status).toBe("running");
    // retry after such a failure starts over with a fresh attempt counter
    expect((await call(t, "POST", `/api/v1/missions/${b}/retry`, h)).status).toBe(202);
    await t.s.queue.idle();
    expect((await call(t, "GET", `/api/v1/missions/${b}`, h)).body.status).toBe("completed");
  });

  it("an interrupted run's evidence is rebuilt, not duplicated", async () => {
    const t = await app();
    const h = await register(t);
    const mid = await create(t, h);
    await t.s.repo.addEvidence(mid, "E1", { evidence_id: "E1", stale: true });
    await t.s.repo.addEvidence(mid, "E2", { evidence_id: "E2", stale: true });
    await orphan(t, mid, 1, null, null);
    await t.s.queue.tick();
    await t.s.queue.idle();
    const ev = (await call(t, "GET", `/api/v1/missions/${mid}/evidence`, h)).body.evidence;
    expect(ev).toHaveLength(1);
    expect(ev[0].stale).toBeUndefined();
  });

  it("stop() gives leases back so the next process picks the mission up at once", async () => {
    let entered!: () => void;
    const started = new Promise<void>((r) => (entered = r));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow: Pipeline = async (ctx) => {
      entered();
      await gate;
      await ctx.checkCancelled();
      return okPipeline(ctx);
    };
    const t = await app({ pipelines: { business_starter: slow } });
    const h = await register(t);
    const mid = await create(t, h);
    await call(t, "POST", `/api/v1/missions/${mid}/run`, h);
    await started;
    await t.s.queue.stop();
    release();
    await t.s.queue.idle();
    const m = (await t.s.repo.getMissionAny(mid))!;
    expect(m.status).toBe("running");
    expect(m.leaseOwner).toBeNull();
    expect((await t.s.repo.orphanedMissions()).map((x) => x.id)).toEqual([mid]);
  });
});

describe("evidence numbering", () => {
  it("parallel searches never share an evidence id", async () => {
    const s = new FakeSearch([
      ["a", [["https://a.com/1", "A1", "x"], ["https://a.com/2", "A2", "x"]]],
      ["b", [["https://b.com/1", "B1", "x"], ["https://a.com/1", "dup", "x"]]],
    ]);
    const par: Pipeline = async (ctx) => {
      const { groups } = await ctx.searchMany(["a", "b"]);
      expect(groups[1]![1]!.evidence_id).toBe(groups[0]![0]!.evidence_id); // the same URL is one piece of evidence
      return okPipeline(ctx);
    };
    const t = await app({ pipelines: { business_starter: par }, providers: fakeProviders({ search: new FakeSearch([...s.rules, ...search().rules]), llm: new FakeLLM() }) });
    const h = await register(t);
    const mid = await create(t, h);
    expect((await runToEnd(t, h, mid)).status).toBe("completed");
    const ids = (await call(t, "GET", `/api/v1/missions/${mid}/evidence`, h)).body.evidence.map((e: { evidence_id: string }) => e.evidence_id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(4);
  });
});
