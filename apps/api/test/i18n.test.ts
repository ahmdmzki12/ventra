import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { errorEn } from "../src/lib/errors-en.js";
import { requestLang, tx, withLang } from "../src/lib/i18n.js";
import { H, makeApp, register, useTestDb } from "./helpers.js";

useTestDb();

describe("interface language", () => {
  it("reads the language from the header, then the cookie, then Accept-Language", () => {
    expect(requestLang({ "x-ventra-lang": "en", "accept-language": "id-ID" })).toBe("en");
    expect(requestLang({}, { ventra_lang: "en" })).toBe("en");
    expect(requestLang({ "accept-language": "ms-MY,en;q=0.8" })).toBe("id");
    expect(requestLang({ "accept-language": "ja-JP,ja;q=0.9" })).toBe("en");
    expect(requestLang({})).toBe("id");
    expect(withLang("en", () => tx("Halo", "Hello"))).toBe("Hello");
    expect(tx("Halo", "Hello")).toBe("Halo");
  });

  it("answers errors in the request's language, through every await of the request", async () => {
    const { client: c } = await makeApp();
    const id = await c.post("/api/v1/auth/login", { email: "nobody@example.com", password: "supersecret1" });
    expect(id.body.error.message).toBe("Email atau kata sandi salah.");
    const en = await c.post("/api/v1/auth/login", { email: "nobody@example.com", password: "supersecret1" }, { "x-ventra-lang": "en" });
    expect(en.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(en.body.error.message).toBe("Incorrect email or password.");
    const cookie = await c.req("POST", "/api/v1/auth/login", { json: { email: "x@example.com", password: "supersecret1" }, headers: { cookie: "ventra_lang=en" } });
    expect(cookie.body.error.message).toBe("Incorrect email or password.");
  });

  it("writes the verification email in the sign-up language and remembers it on the account", async () => {
    const t = await makeApp();
    const r = await t.client.post("/api/v1/auth/register", { email: "en@example.com", password: "supersecret1" }, { "x-ventra-lang": "en" });
    expect(r.status).toBe(201);
    expect(r.body.user.lang).toBe("en");
    const mail = t.mailer.outbox.at(-1)!;
    expect(mail.subject).toBe("Confirm your email address - Ventra");
    expect(mail.text).toContain("Thank you for signing up for Ventra");

    // the account's choice can be changed, and later emails follow it
    const put = await t.app.inject({ method: "PUT", url: "/api/v1/account/lang", headers: { ...H, cookie: `ventra_session=${r.cookies.ventra_session}` }, payload: { lang: "id" } });
    expect(put.statusCode).toBe(200);
    expect(put.json().user.lang).toBe("id");
    // the resend cooldown answers in the request's language (a message with a number in it)
    const again = await t.app.inject({ method: "POST", url: "/api/v1/auth/verify/resend", headers: { ...H, "x-ventra-lang": "en", cookie: `ventra_session=${r.cookies.ventra_session}` }, payload: {} });
    expect(again.statusCode).toBe(429);
    expect(again.json().error.message).toMatch(/^Please wait \d+ seconds before resending\.$/);
    // the account says Indonesian now: a password reset asked for in English is still written in Indonesian
    await t.client.post("/api/v1/auth/forgot", { email: "en@example.com" }, { ...H, "x-ventra-lang": "en" });
    expect(t.mailer.outbox.at(-1)!.subject).toBe("Permintaan atur ulang kata sandi - Ventra");
    const bad = await t.app.inject({ method: "PUT", url: "/api/v1/account/lang", headers: { ...H, cookie: `ventra_session=${r.cookies.ventra_session}` }, payload: { lang: "fr" } });
    expect(bad.statusCode).toBe(422);
  });

  it("saves the language with a new mission", async () => {
    const t = await makeApp();
    const auth = await register(t, "m@example.com");
    const r = await t.client.post("/api/v1/missions", { type: "smart_purchase", input: { url: "https://shop.example.com/iphone" } }, { ...auth, "x-ventra-lang": "en" });
    expect(r.status).toBe(201);
    const m = await t.s.repo.getMissionAny(r.body.id ?? r.body.mission?.id);
    expect(m?.input.lang).toBe("en");
  });

  it("has English for every error message the API throws", () => {
    const files: string[] = [];
    const walk = (d: string) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith(".ts") && files.push(join(d, f))));
    walk(join(__dirname, "../src"));
    const missing: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/(?:ApiError\(\s*"[A-Z_]+",\s*|EmailRejected\(\s*|DB_MESSAGES[^=]*=\s*\{[^}]*?:\s*)"([^"]+)"/g)) {
        if (errorEn(m[1]!) === m[1]) missing.push(m[1]!);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("report language", () => {
  it("a mission created in English gets an English report; Indonesian stays the default", async () => {
    const { FakeSearch } = await import("./fakes.js");
    const { mkUpload, report, runMission, smartApp, SP_SEARCH, spLlm, events } = await import("./smart-fixtures.js");
    const { DISCLAIMER, DISCLAIMER_EN } = await import("../src/pipeline/validator.js");
    const { t, h } = await smartApp(spLlm(), new FakeSearch(SP_SEARCH));
    const en = { ...h, "x-ventra-lang": "en" };
    const { mid, m } = await runMission(t, en, "smart_purchase", { upload_ids: [await mkUpload(t, en)] });
    expect(m.status, JSON.stringify(m)).toBe("completed");
    const r = await report(t, en, mid);
    expect(r.risk.label).toBe("HIGH RISK");
    expect(r.disclaimer).toBe(DISCLAIMER_EN);
    expect(r.sections[0].title).toBe("Executive Summary");
    expect(r.simple.headline).toBe("Better not to pay yet");
    const labels = (await events(t, en, mid)).filter((e: any) => e.type === "task_started").map((e: any) => e.payload.label);
    expect(labels).toContain("Writing the report");
    expect(labels.join(" ")).not.toMatch(/Menyusun|Memeriksa/);

    const id = await runMission(t, h, "smart_purchase", { upload_ids: [await mkUpload(t, h)] });
    const r2 = await report(t, h, id.mid);
    expect(r2.risk.label).toBe("RISIKO TINGGI");
    expect(r2.disclaimer).toBe(DISCLAIMER);
    expect(r2.sections[0].title).toBe("Ringkasan Eksekutif");
  });
});
