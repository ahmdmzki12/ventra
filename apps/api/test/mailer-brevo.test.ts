// Brevo HTTP API mailer: request shape and how failures are classified.
import { describe, expect, it } from "vitest";
import { BrevoApiMailer, MailError, buildMailer, parseSender } from "../src/lib/mailer.js";
import { loadConfig } from "../src/config/env.js";

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body = "{}") {
  const calls: Call[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe("Brevo API mailer", () => {
  it("parses MAIL_FROM", () => {
    expect(parseSender("Ventra <a@b.co>")).toEqual({ name: "Ventra", email: "a@b.co" });
    expect(parseSender('"Tim X" <x@y.id>')).toEqual({ name: "Tim X", email: "x@y.id" });
    expect(parseSender("a@b.co")).toEqual({ name: "Ventra", email: "a@b.co" });
  });

  it("posts the message with the api key", async () => {
    const { f, calls } = fakeFetch(201, '{"messageId":"1"}');
    const m = new BrevoApiMailer("xkeysib-abc", "Ventra <noreply@ventra.web.id>", f);
    await m.send("ana@example.com", "Halo", "Isi pesan\n\nhttps://x.y/z", ["Buka", "https://x.y/z"]);
    expect(calls[0]!.url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((calls[0]!.init.headers as Record<string, string>)["api-key"]).toBe("xkeysib-abc");
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ sender: { name: "Ventra", email: "noreply@ventra.web.id" }, to: [{ email: "ana@example.com" }], subject: "Halo" });
    expect(body.htmlContent).toContain("Buka");
  });

  it("classifies failures", async () => {
    const kind = async (status: number, body: string) => {
      const m = new BrevoApiMailer("k", "Ventra <a@b.co>", fakeFetch(status, body).f);
      return m.send("t@example.com", "s", "t").then(
        () => "ok",
        (e: MailError) => e.kind,
      );
    };
    expect(await kind(401, '{"code":"unauthorized"}')).toBe("auth");
    expect(await kind(400, '{"message":"sender is not valid"}')).toBe("sender");
    expect(await kind(500, "oops")).toBe("smtp");
    const down = new BrevoApiMailer("k", "a@b.co", (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch);
    await expect(down.send("t@example.com", "s", "t")).rejects.toMatchObject({ kind: "connection" });
  });

  it("BREVO_API_KEY takes precedence over SMTP settings", () => {
    const c = loadConfig({ NODE_ENV: "production", BREVO_API_KEY: "xkeysib-1", MAIL_FROM: "Ventra <a@b.co>", SMTP_HOST: "smtp.example.com" });
    expect(buildMailer(c).describe).toContain("API Brevo");
  });
});
