export type VentraFeature = "smart_purchase" | "business_starter";

/** Unfinished accounts retain access while onboarding; completed accounts use their saved goal. */
export function hasFeatureAccess(goal: string | null, feature: string, onboarded = true): boolean {
  if (feature !== "smart_purchase" && feature !== "business_starter") return false;
  if (goal === "both") return true;
  if (goal === "smart") return feature === "smart_purchase";
  if (goal === "business") return feature === "business_starter";
  return !onboarded || feature === "business_starter";
}
