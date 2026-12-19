import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { jpegWithExif, pngWithMeta, webpLossyWithMeta } from "./fixtures/images.js";
import { makeApp, register, useTestDb } from "./helpers.js";

useTestDb();

const upload = (t: Awaited<ReturnType<typeof makeApp>>, hdr: Record<string, string>, body: Buffer | string, type: string) =>
  t.client.req("POST", "/api/v1/uploads", { body, headers: { ...hdr, "content-type": type }, noCookies: true });

describe("uploads", () => {
  it("stores a valid JPEG without its EXIF/GPS metadata, private to the owner", async () => {
    const t = await makeApp();
    const hdr = await register(t);
    const r = await upload(t, hdr, jpegWithExif, "image/jpeg");
    expect(r.status).toBe(201);
    expect(r.body.mime).toBe("image/jpeg");
    const u = await t.s.repo.getUpload((await t.s.repo.getUserByEmail("alice@example.com"))!.id, r.body.upload_id);
    expect(u?.path.startsWith(t.uploadDir)).toBe(true);
    const saved = readFileSync(u!.path);
    expect(saved.includes("Secret")).toBe(false);
    expect(saved.length).toBe(r.body.bytes);
    expect(statSync(u!.path).mode & 0o777).toBe(0o600);
  });

  it("PNG and WebP lose their metadata too", async () => {
    const t = await makeApp();
    const hdr = await register(t);
    for (const [img, type] of [[pngWithMeta, "image/png"], [webpLossyWithMeta, "image/webp"]] as const) {
      const r = await upload(t, hdr, img, type);
      expect(r.status, type).toBe(201);
    }
    const dir = readdirSync(t.uploadDir)[0]!;
    for (const f of readdirSync(join(t.uploadDir, dir))) expect(readFileSync(join(t.uploadDir, dir, f)).includes("Secret")).toBe(false);
  });

  it.each([
    ["text/html", Buffer.from("<html>x</html>")],
    ["image/png", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("garbage")])],
    ["image/png", jpegWithExif],
    ["image/png", Buffer.alloc(0)],
  ])("rejects %s with bad content", async (type, data) => {
    const t = await makeApp();
    const hdr = await register(t);
    const r = await upload(t, hdr, data, type);
    expect([400, 413]).toContain(r.status);
    expect(r.body.error.code).toBe("UPLOAD_REJECTED");
  });

  it("rejects a file over the limit", async () => {
    const t = await makeApp({ MAX_UPLOAD_MB: "1" });
    const hdr = await register(t);
    const r = await upload(t, hdr, Buffer.alloc(1024 * 1024 + 10, 1), "image/png");
    expect(r.status).toBe(413);
    expect(r.body.error.code).toBe("UPLOAD_REJECTED");
  });

  it("needs a verified account; uploads are deleted with the account data", async () => {
    const t = await makeApp();
    expect((await t.client.req("POST", "/api/v1/uploads", { body: jpegWithExif, headers: { "content-type": "image/jpeg" } })).status).toBe(401);
    const hdr = await register(t);
    const r = await upload(t, hdr, jpegWithExif, "image/jpeg");
    const owner = (await t.s.repo.getUserByEmail("alice@example.com"))!.id;
    const path = (await t.s.repo.getUpload(owner, r.body.upload_id))!.path;
    expect((await t.client.req("DELETE", "/api/v1/account/data", { headers: hdr, noCookies: true })).status).toBe(200);
    expect(await t.s.repo.getUpload(owner, r.body.upload_id)).toBeUndefined();
    expect(() => statSync(path)).toThrow();
  });

  it("another user cannot see someone else's upload", async () => {
    const t = await makeApp();
    const a = await register(t, "alice@example.com");
    await register(t, "bob@example.com");
    const id = (await upload(t, a, jpegWithExif, "image/jpeg")).body.upload_id;
    const bob = (await t.s.repo.getUserByEmail("bob@example.com"))!.id;
    expect(await t.s.repo.getUpload(bob, id)).toBeUndefined();
  });
});
