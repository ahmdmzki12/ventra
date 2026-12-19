import { chmod, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import type { FastifyInstance } from "fastify";
import { maxUploadBytes, uploadDir } from "../../config/env.js";
import { sha256Hex } from "../../lib/crypto.js";
import { ApiError } from "../../lib/errors.js";
import { EXT, UPLOAD_MSG, UploadError, stripMetadata, validateUpload, type ImageMime } from "../../lib/image.js";
import type { Services } from "../../services.js";
import { currentUser } from "../auth/session.js";

/** Maps an UploadError message to the HTTP status the API returns (413 for too large, 400 otherwise). */
const STATUS: Record<string, number> = {
  "empty file": 400,
  "file too large": 413,
  "unsupported file type": 400,
  "declared type does not match file content": 400,
  "image could not be decoded": 400,
};

export async function uploadRoutes(app: FastifyInstance, { services: s }: { services: Services }): Promise<void> {
  const maxBytes = maxUploadBytes(s.config);
  const dir = uploadDir(s.config);

  // The image bytes arrive as a raw body (not JSON). A small margin over the limit lets the handler
  // reject an oversized file with UPLOAD_REJECTED (413) instead of Fastify's generic body-too-large error.
  const limit = maxBytes + 1024 * 1024;
  app.addContentTypeParser(
    ["image/jpeg", "image/png", "image/webp", "application/octet-stream", "text/html"],
    { parseAs: "buffer", bodyLimit: limit },
    (_req, body, done) => done(null, body),
  );

  app.post("/api/v1/uploads", { bodyLimit: limit }, async (req, reply) => {
    const u = await currentUser(s, req);
    const data = Buffer.isBuffer(req.body) ? (req.body as Buffer) : undefined;
    const declared = String(req.headers["content-type"] ?? "").split(";")[0]!.trim();
    let mime: ImageMime;
    try {
      mime = validateUpload(declared, data, maxBytes);
    } catch (e) {
      if (e instanceof UploadError) throw new ApiError("UPLOAD_REJECTED", UPLOAD_MSG[e.message] ?? e.message, STATUS[e.message] ?? 400);
      throw e;
    }
    const clean = stripMetadata(mime, data!);
    const name = `${randomUUID().replace(/-/g, "")}${EXT[mime]}`;
    const path = join(dir, u.id, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, clean, { mode: 0o600 });
    await chmod(path, 0o600);
    const id = await s.repo.addUpload({
      owner: u.id,
      path,
      mime,
      bytes: clean.length,
      sha256: sha256Hex(clean),
      retentionDays: s.config.UPLOAD_RETENTION_DAYS,
    });
    return reply.code(201).send({ upload_id: id, mime, bytes: clean.length });
  });
}
