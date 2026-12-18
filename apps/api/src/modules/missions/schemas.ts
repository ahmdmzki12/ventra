import { parseMoney } from "@ventra/core";
import { z } from "zod";
import { checkUrlSyntax, UnsafeUrl } from "../../lib/safe-url.js";

export const MISSION_TYPES = ["business_starter", "smart_purchase"] as const;
export type MissionType = (typeof MISSION_TYPES)[number];

const optStr = (max: number) => z.string().max(max).nullish().transform((v) => v ?? null);

/** Money as a non-negative decimal string. People type prices the Indonesian way ('11.400.000', 'Rp 45.000'). */
const money = z
  .union([z.string().max(40), z.number()])
  .nullish()
  .transform((v, ctx) => {
    if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return null;
    if (typeof v === "number") {
      if (!Number.isFinite(v) || v < 0) {
        ctx.addIssue({ code: "custom", message: "harus angka 0 atau lebih" });
        return z.NEVER;
      }
      return String(v);
    }
    const p = parseMoney(v);
    if (p === null) {
      ctx.addIssue({ code: "custom", message: "harga tidak dikenali; tulis angka saja, mis. 45000" });
      return z.NEVER;
    }
    return p.toString();
  });

export const manualListing = z.object({
  product: optStr(200),
  price: money,
  seller: optStr(200),
  // optional store data typed by the user (unverified: it can only add caution, never reassurance)
  store_rating: optStr(20),
  review_count: optStr(40),
  sold: optStr(40),
  store_label: optStr(80),
});

export const smartPurchaseInput = z
  .object({
    upload_ids: z.array(z.string().max(40)).max(5).default([]),
    url: z
      .string()
      .max(2000)
      .nullish()
      .transform((v, ctx) => {
        if (v === null || v === undefined || !v.trim()) return null;
        try {
          return checkUrlSyntax(v);
        } catch (e) {
          ctx.addIssue({ code: "custom", message: e instanceof UnsafeUrl ? e.message : "URL is not valid" });
          return z.NEVER;
        }
      }),
    manual: manualListing.nullish().transform((v) => v ?? null),
    allow_equivalent: z.boolean().default(false),
    budget_max: money,
  })
  .refine(
    (v) => {
      const m = v.manual;
      return v.upload_ids.length > 0 || !!v.url || !!(m && (m.product || m.price !== null || m.seller));
    },
    { message: "provide a screenshot, a link, or manual product details" },
  );

export const businessStarterInput = z.object({
  description: z.string().min(10).max(2000),
  capital: money,
  location: optStr(200),
  preferences: optStr(1000),
  assumptions: z.record(z.string(), z.unknown()).nullish().transform((v) => v ?? null),
});

export const missionCreate = z.object({
  type: z.enum(MISSION_TYPES),
  input: z.record(z.string(), z.unknown()),
});

export const actionDecision = z.object({ decision: z.enum(["approve", "reject"]) });

export type SmartPurchaseInput = z.infer<typeof smartPurchaseInput>;
export type BusinessStarterInput = z.infer<typeof businessStarterInput>;
