import { z } from "zod";

export const healthSchema = z.object({
  status: z.literal("ok"),
  version: z.string(),
  providers_missing: z.array(z.string()).nullable(),
});
export type Health = z.infer<typeof healthSchema>;
