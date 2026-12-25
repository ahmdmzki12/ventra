import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { hasFeatureAccess } from "@ventra/shared";
import { maxUploadBytes, uploadDir } from "../../config/env.js";
import type { User } from "../../db/schema.js";
import { sha256Hex } from "../../lib/crypto.js";
import { ApiError } from "../../lib/errors.js";
import { EXT, stripMetadata, UPLOAD_MSG, UploadError, validateUpload } from "../../lib/image.js";
import type { Services } from "../../services.js";
import { currentUser } from "../auth/session.js";

const tooLarge = () => new ApiError("UPLOAD_REJECTED", "File terlalu besar.", 413);

/**
 * POST /api/v1/uploads with the raw image as the body (Content-Type: image/png | image/jpeg | image/webp).
 * Files go to UPLOAD_DIR/<user id>/ (outside the app folder), without metadata, readable only by the app.
 */
export async function uploadRoutes(app: FastifyInstance, { services: s }: { services: Services }): Promise<void> {
  const max = maxUploadBytes(s.config);
  const users = new WeakMap<FastifyRequest, User>();

  // Any body type is read as bytes here; the real type is checked from the content, not from this header.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: max }, (_req, body, done) => done(null, body));

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ApiError) return reply.status(err.status).send(err.body());
    if ((err as { code?: string }).code === "FST_ERR_CTP_BODY_TOO_LARGE") return reply.status(413).send(tooLarge().body());
    throw err;
  });

  app.post(
    "/api/v1/uploads",
    {
      // Sign-in is checked before the body is read, so strangers cannot make the server read 8 MB.
      onRequest: async (req) => {
        const user = await currentUser(s, req);
        if (!hasFeatureAccess(user.goal, "smart_purchase", !!user.onboardedAt)) {
          throw new ApiError("FORBIDDEN", "Fitur cek iklan tidak diaktifkan untuk akun ini.", 403);
        }
        users.set(req, user);
        if (Number(req.headers["content-length"] ?? 0) > max) throw tooLarge();
      },
    },
    async (req, reply) => {
      const user = users.get(req)!;
      const declared = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
      let mime;
      let data: Buffer;
      try {
        mime = validateUpload(declared, req.body as Buffer | undefined, max);
        data = stripMetadata(mime, req.body as Buffer);
      } catch (e) {
        if (e instanceof UploadError) {
          throw new ApiError("UPLOAD_REJECTED", UPLOAD_MSG[e.message] ?? "Gambar tidak bisa diproses. Gunakan PNG, JPEG, atau WebP.", 400);
        }
        throw e;
      }
      const dir = join(uploadDir(s.config), user.id);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const path = join(dir, `${randomUUID().replace(/-/g, "")}${EXT[mime]}`);
      await writeFile(path, data, { mode: 0o600 });
      const id = await s.repo.addUpload({
        owner: user.id,
        path,
        mime,
        bytes: data.length,
        sha256: sha256Hex(data),
        retentionDays: s.config.UPLOAD_RETENTION_DAYS,
      });
      return reply.status(201).send({ upload_id: id, mime, bytes: data.length });
    },
  );
}
