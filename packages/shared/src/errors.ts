import { z } from "zod";

/** Every API error has this shape (same as the Python version). */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).default({}),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
