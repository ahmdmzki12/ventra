import type { Pipelines } from "../pipeline/runner.js";
import { businessStarterPipeline } from "./business-starter.js";
import { smartPurchasePipeline } from "./smart/index.js";

/** Mission type -> pipeline. */
export const PIPELINES: Pipelines = {
  smart_purchase: smartPurchasePipeline,
  business_starter: businessStarterPipeline,
};
