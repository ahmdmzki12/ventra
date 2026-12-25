import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/lib/crypto.js";
import { hasFeatureAccess } from "@ventra/shared";
import { checkDeliverable, checkSyntax, EmailRejected, validateEmail, type MxStatus } from "../src/lib/email-check.js";
import { classifySmtpError, renderHtml } from "../src/lib/mailer.js";
import { Limiter } from "../src/lib/rate-limit.js";
import { decodeJwtPayload } from "../src/modules/auth/oauth.js";

describe("email checks", () => {
  it.each(["a..b@gmail.com", ".a@gmail.com", "a@gmail", "a@-x.com", "a b@gmail.com", "a@localhost", "ana@test.invalid"])("rejects %s", (bad) => {
    expect(() => checkSyntax(bad)).toThrow(EmailRejected);
  });

  it("catches typos and throwaway inboxes, normalises case and spaces", async () => {
    expect(() => checkSyntax("ana@gmial.com")).toThrow(expect.objectContaining({ code: "EMAIL_TYPO", message: expect.stringContaining("gmail.com") }));
    expect(() => checkSyntax("ana@mailinator.com")).toThrow(expect.objectContaining({ code: "EMAIL_DISPOSABLE" }));
    expect(await validateEmail("  Ana.Putri+x@Gmail.com ", false)).toBe("ana.putri+x@gmail.com");
  });

  it("refuses domains that cannot receive mail; allows when DNS cannot answer", async () => {
    const mx = (s: MxStatus) => async () => s;
    await expect(checkDeliverable("a@nope.example", mx("nxdomain"))).rejects.toMatchObject({ code: "EMAIL_UNDELIVERABLE" });
    await expect(checkDeliverable("a@nomail.example", mx("nullmx"))).rejects.toMatchObject({ code: "EMAIL_UNDELIVERABLE" });
    await expect(checkDeliverable("a@x.example", mx("error"))).resolves.toBeUndefined();
    await expect(checkDeliverable("a@x.example", mx("ok"))).resolves.toBeUndefined();
  });
});

describe("passwords", () => {
  it("hashes with scrypt and verifies; a Python-made hash also verifies", async () => {
    const h = await hashPassword("supersecret1");
    expect(await verifyPassword("supersecret1", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
    // made by the Python version: legacy ventra_api.auth.hash_password("supersecret1")
    const py = "scrypt$a1be234e9226181bfb9d77d6768b2792$56597b613746edaa48f986490b49afab509519ba3b518e10456fb34830eeb06e";
    expect(await verifyPassword("supersecret1", py)).toBe(true);
    expect(await verifyPassword("supersecret2", py)).toBe(false);
  });
});

describe("limiter", () => {
  it("blocks after max failures inside the window and forgets after it", () => {
    let t = 0;
    const l = new Limiter(3, 1000, () => t);
    for (let i = 0; i < 3; i++) l.fail("k");
    expect(l.blocked("k")).toBe(true);
    t = 1001;
    expect(l.blocked("k")).toBe(false);
    l.fail("k");
    l.clear("k");
    expect(l.blocked("k")).toBe(false);
  });
});

describe("mailer", () => {
  it("classifies SMTP failures for the admin", () => {
    expect(classifySmtpError({ code: "EAUTH" }).kind).toBe("auth");
    expect(classifySmtpError({ code: "EENVELOPE", command: "RCPT TO" }).kind).toBe("recipient");
    expect(classifySmtpError({ code: "EENVELOPE", command: "MAIL FROM" }).kind).toBe("sender");
    expect(classifySmtpError({ code: "ECONNECTION" }).kind).toBe("connection");
    expect(classifySmtpError({ code: "ETLS" }).kind).toBe("tls");
    expect(classifySmtpError(new Error("x")).kind).toBe("smtp");
  });

  it("escapes text in the HTML version and turns the link into a button", () => {
    const html = renderHtml("Halo <b>,\n\nhttps://x.example/verify/abc\n\nSalam", ["Verifikasi", "https://x.example/verify/abc"]);
    expect(html).toContain("Halo &lt;b&gt;,");
    expect(html).toContain('href="https://x.example/verify/abc"');
    expect(html).not.toContain("<p style=\"margin:0 0 16px;font-size:15px;line-height:1.65;color:#2b3152\">https://x.example"); // raw link paragraph replaced by the button
    expect(html.indexOf("href=\"https://x.example")).toBeLessThan(html.indexOf(">Salam</p>")); // button sits where the link was
    expect(renderHtml("Halo", null, { heading: "Judul <x>", baseUrl: "https://v.id/" })).toContain("Judul &lt;x&gt;");
    expect(renderHtml("Halo", null, { baseUrl: "https://v.id/" })).toContain('src="https://v.id/email-header.jpg"');
  });
});

describe("oauth helpers", () => {
  it("reads a JWT payload and refuses garbage", () => {
    const tok = `x.${Buffer.from(JSON.stringify({ a: 1 })).toString("base64url")}.y`;
    expect(decodeJwtPayload(tok)).toEqual({ a: 1 });
    expect(() => decodeJwtPayload("nope")).toThrow("invalid_token");
  });

  describe("onboarding feature access", () => {
    it("enables only the selected dashboard after onboarding and keeps legacy both-goal accounts working", () => {
      expect(hasFeatureAccess("smart", "smart_purchase")).toBe(true);
      expect(hasFeatureAccess("smart", "business_starter")).toBe(false);
      expect(hasFeatureAccess("business", "business_starter")).toBe(true);
      expect(hasFeatureAccess("business", "smart_purchase")).toBe(false);
      expect(hasFeatureAccess("both", "smart_purchase")).toBe(true);
      expect(hasFeatureAccess("both", "business_starter")).toBe(true);
      expect(hasFeatureAccess(null, "smart_purchase", true)).toBe(false);
      expect(hasFeatureAccess(null, "business_starter", true)).toBe(true);
      expect(hasFeatureAccess(null, "smart_purchase", false)).toBe(true);
    });
  });
});
