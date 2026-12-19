import { crc32 } from "node:zlib";

// Upload checks without native modules (shared hosting cannot build sharp/Pillow-like libraries):
// 1. the real type comes from the file's first bytes, never from the declared type or the name;
// 2. metadata (EXIF incl. GPS location, XMP, text comments, thumbnails after the image) is removed by
//    rewriting the file's container structure. Pixel data is copied untouched.
// A file whose structure does not parse is refused as "could not be decoded".

export const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
export type ImageMime = (typeof ALLOWED_MIME)[number];
export const EXT: Record<ImageMime, string> = { "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp" };
export const MAX_PIXELS = 40_000_000;

export class UploadError extends Error {}

export function sniffImage(data: Buffer): ImageMime | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 12 && data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export function validateUpload(declared: string, data: Buffer | undefined, maxBytes = 8 * 1024 * 1024): ImageMime {
  if (!data || data.length === 0) throw new UploadError("empty file");
  if (data.length > maxBytes) throw new UploadError("file too large");
  const real = sniffImage(data);
  if (!real) throw new UploadError("unsupported file type");
  if (declared !== real) throw new UploadError("declared type does not match file content");
  return real;
}

const bad = (): never => {
  throw new UploadError("image could not be decoded");
};

function checkSize(w: number, h: number): void {
  if (!(w > 0 && h > 0) || w * h > MAX_PIXELS) bad();
}

// ---------------- PNG ----------------
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function stripPng(b: Buffer): Buffer {
  const out: Buffer[] = [b.subarray(0, 8)];
  let i = 8;
  let first = true;
  let idat = false;
  let end = false;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i);
    const type = b.toString("latin1", i + 4, i + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || len > b.length || i + 12 + len > b.length) bad();
    if (crc32(b.subarray(i + 4, i + 8 + len)) !== b.readUInt32BE(i + 8 + len)) bad();
    if (first) {
      if (type !== "IHDR" || len !== 13) bad();
      checkSize(b.readUInt32BE(i + 8), b.readUInt32BE(i + 12));
      first = false;
    }
    if (type === "IDAT") idat = true;
    if (!PNG_DROP.has(type)) out.push(b.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === "IEND") {
      end = true;
      break; // anything after IEND is dropped
    }
  }
  if (!end || !idat) bad();
  return Buffer.concat(out);
}

// ---------------- JPEG ----------------
const isSof = (m: number) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

function keepJpegSegment(marker: number, seg: Buffer): boolean {
  if (marker === 0xe0 || marker === 0xee) return true; // JFIF / Adobe (colour transform)
  if (marker === 0xe2) return seg.toString("latin1", 4, 16) === "ICC_PROFILE\0"; // colour profile yes, FlashPix/MPF no
  if (marker >= 0xe1 && marker <= 0xef) return false; // EXIF, XMP, IPTC/Photoshop, ...
  if (marker === 0xfe) return false; // comment
  return true;
}

function stripJpeg(b: Buffer): Buffer {
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  let sof = false;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) bad();
    let m = b[i + 1] ?? 0;
    while (m === 0xff && i + 2 < b.length) {
      i++; // fill bytes
      m = b[i + 1] ?? 0;
    }
    if (m === 0xd9 || m === 0xd8) bad(); // end/start of image before any scan
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      out.push(b.subarray(i, i + 2));
      i += 2;
      continue;
    }
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) bad();
    const seg = b.subarray(i, i + 2 + len);
    if (isSof(m)) {
      if (len < 7) bad();
      checkSize(b.readUInt16BE(i + 7), b.readUInt16BE(i + 5));
      sof = true;
    }
    if (m === 0xda) {
      if (!sof) bad();
      // Entropy-coded data never contains FF D9 except as the real end marker (0xFF is stuffed as FF 00),
      // so the first FF D9 ends the image. Everything after it (trailers, extra pictures) is dropped.
      const eoi = b.indexOf(Buffer.from([0xff, 0xd9]), i + 2 + len);
      if (eoi < 0) bad(); // truncated
      out.push(b.subarray(i, eoi + 2));
      return Buffer.concat(out);
    }
    if (keepJpegSegment(m, seg)) out.push(seg);
    i += 2 + len;
  }
  return bad();
}

// ---------------- WebP ----------------
function stripWebp(b: Buffer): Buffer {
  const riffEnd = 8 + b.readUInt32LE(4);
  if (riffEnd > b.length || riffEnd < 12) bad();
  const out: Buffer[] = [];
  let i = 12;
  let image = false;
  let size = false;
  while (i + 8 <= riffEnd) {
    const fourcc = b.toString("latin1", i, i + 4);
    const len = b.readUInt32LE(i + 4);
    const padded = len + (len & 1);
    if (i + 8 + len > riffEnd) bad();
    const data = b.subarray(i + 8, i + 8 + len);
    if (fourcc === "EXIF" || fourcc === "XMP ") {
      i += 8 + padded;
      continue;
    }
    const chunk = Buffer.from(b.subarray(i, Math.min(i + 8 + padded, riffEnd)));
    if (fourcc === "VP8X") {
      if (len < 10) bad();
      chunk[8] = (chunk[8] ?? 0) & ~0x0c; // clear the EXIF and XMP flags
      checkSize(1 + data.readUIntLE(4, 3), 1 + data.readUIntLE(7, 3));
      size = true;
    } else if (fourcc === "VP8 ") {
      if (len < 10 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) bad();
      if (!size) checkSize(data.readUInt16LE(6) & 0x3fff, data.readUInt16LE(8) & 0x3fff);
      image = size = true;
    } else if (fourcc === "VP8L") {
      if (len < 5 || data[0] !== 0x2f) bad();
      const bits = data.readUInt32LE(1);
      if (!size) checkSize((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
      image = size = true;
    } else if (fourcc === "ANMF") {
      image = true;
    }
    out.push(chunk);
    i += 8 + padded;
  }
  if (!image || !size) bad();
  const body = Buffer.concat(out);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(4 + body.length, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}

/** Returns a copy without metadata; throws UploadError("image could not be decoded") on a broken file. */
export function stripMetadata(mime: ImageMime, data: Buffer): Buffer {
  try {
    if (mime === "image/png") return stripPng(data);
    if (mime === "image/jpeg") return stripJpeg(data);
    return stripWebp(data);
  } catch (e) {
    if (e instanceof UploadError) throw e;
    return bad(); // RangeError from a truncated buffer, etc.
  }
}

/** Upload rejections are shown to the user as-is, so they are in Indonesian. */
export const UPLOAD_MSG: Record<string, string> = {
  "empty file": "File kosong.",
  "file too large": "File terlalu besar.",
  "unsupported file type": "Jenis file tidak didukung. Gunakan PNG, JPEG, atau WebP.",
  "declared type does not match file content": "Isi file tidak sesuai dengan jenisnya. Simpan ulang sebagai PNG atau JPEG lalu coba lagi.",
  "image could not be decoded": "Gambar rusak atau tidak bisa dibaca.",
};
