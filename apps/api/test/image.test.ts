import { deflateSync } from "node:zlib";
import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { sniffImage, stripMetadata, UploadError, validateUpload } from "../src/lib/image.js";
import { jpegPlain, jpegWithExif, pngWithMeta, webpLosslessWithMeta, webpLossyWithMeta } from "./fixtures/images.js";

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(w: number, h: number, extra: Buffer[] = []): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.alloc((w * 3 + 1) * Math.min(h, 2));
  return Buffer.concat([PNG_SIG, chunk("IHDR", ihdr), ...extra, chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

describe("sniff and validate", () => {
  it("recognises real images by their bytes", () => {
    expect(sniffImage(pngWithMeta)).toBe("image/png");
    expect(sniffImage(jpegPlain)).toBe("image/jpeg");
    expect(sniffImage(webpLossyWithMeta)).toBe("image/webp");
    expect(sniffImage(Buffer.from("<script>alert(1)</script>"))).toBeNull();
  });

  it.each([
    ["image/png", Buffer.alloc(0), "empty file"],
    ["image/png", jpegPlain, "declared type does not match file content"],
    ["text/html", Buffer.from("<html>"), "unsupported file type"],
    ["image/png", Buffer.from("<script>alert(1)</script>"), "unsupported file type"],
    ["image/png", Buffer.concat([PNG_SIG, Buffer.alloc(2 * 1024 * 1024)]), "file too large"],
  ])("refuses %s (%#)", (mime, data, msg) => {
    expect(() => validateUpload(mime, data, 1024 * 1024)).toThrow(new UploadError(msg));
  });

  it("accepts a matching type", () => {
    expect(validateUpload("image/jpeg", jpegPlain)).toBe("image/jpeg");
  });
});

describe("stripMetadata", () => {
  it.each([
    ["image/jpeg", jpegWithExif],
    ["image/png", pngWithMeta],
    ["image/webp", webpLosslessWithMeta],
    ["image/webp", webpLossyWithMeta],
  ] as const)("%s: removes EXIF/GPS/XMP/text and keeps a valid file (%#)", (mime, img) => {
    expect(img.includes("Secret")).toBe(true);
    const out = stripMetadata(mime, img);
    expect(out.includes("Secret")).toBe(false);
    expect(out.includes("Exif")).toBe(false);
    expect(sniffImage(out)).toBe(mime);
    expect(stripMetadata(mime, out).equals(out)).toBe(true); // stable: nothing left to strip
  });

  it("JPEG keeps the image data byte for byte", () => {
    const out = stripMetadata("image/jpeg", jpegPlain);
    expect(out.equals(jpegPlain)).toBe(true);
  });

  it("WebP: clears the EXIF/XMP flags and fixes the RIFF size", () => {
    const out = stripMetadata("image/webp", webpLosslessWithMeta);
    expect(out.toString("latin1", 12, 16)).toBe("VP8X");
    expect(out[20]! & 0x0c).toBe(0);
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
  });

  it("PNG: drops text chunks, keeps the rest; refuses a bad checksum", () => {
    const withText = png(4, 4, [chunk("tEXt", Buffer.from("Comment\0SecretX"))]);
    const out = stripMetadata("image/png", withText);
    expect(out.equals(png(4, 4))).toBe(true);
    const broken = Buffer.from(withText);
    broken[broken.length - 20]! ^= 0xff;
    expect(() => stripMetadata("image/png", broken)).toThrow("image could not be decoded");
  });

  it.each([
    ["image/png", Buffer.concat([PNG_SIG, Buffer.from("garbage")])],
    ["image/jpeg", jpegPlain.subarray(0, jpegPlain.length - 40)], // truncated
    ["image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
    ["image/webp", webpLossyWithMeta.subarray(0, 30)],
  ] as const)("refuses a broken %s (%#)", (mime, data) => {
    expect(() => stripMetadata(mime, data)).toThrow("image could not be decoded");
  });

  it("refuses decompression bombs (over 40 million pixels)", () => {
    expect(() => stripMetadata("image/png", png(10_000, 5_000))).toThrow("image could not be decoded");
    expect(() => stripMetadata("image/png", png(6_000, 6_000))).not.toThrow();
  });
});
