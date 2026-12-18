import { z } from "zod";

export const databaseStatus = z.enum(["not_configured", "connecting", "ready", "error"]);

export const healthSchema = z.object({
  /** "degraded": the server runs but the database is not usable yet (see `database`). */
  status: z.enum(["ok", "degraded"]),
  version: z.string(),
  database: databaseStatus,
  providers_missing: z.array(z.string()).nullable(),
});
export type Health = z.infer<typeof healthSchema>;
