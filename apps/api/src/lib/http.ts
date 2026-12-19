import type { z } from "zod";
import { ApiError } from "./errors.js";

/** Validates a request body; errors look like the Python version's 422 answer. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body ?? {});
  if (r.success) return r.data;
  throw new ApiError("INVALID_INPUT", "Data yang dikirim tidak valid.", 422, {
    errors: r.error.issues.slice(0, 5).map((i) => ({ loc: ["body", ...i.path.map(String)], msg: i.message })),
  });
}

/** Collapses whitespace and trims ("  Ana   Putri " -> "Ana Putri"). */
export const squash = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
