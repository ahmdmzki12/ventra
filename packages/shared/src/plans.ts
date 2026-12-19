/** Plan limits (kept on the server; never trust values sent by the browser). Shown on the pricing page. */
export const PLAN_MONTHLY_MISSIONS = { free: 5, pro: 50, team: 200 } as const;
export const PLAN_PRICE_IDR = { free: 0, pro: 50000, team: 100000 } as const;
export type Plan = keyof typeof PLAN_MONTHLY_MISSIONS;

export const isPlan = (p: string): p is Plan => Object.hasOwn(PLAN_MONTHLY_MISSIONS, p);
export const planLimit = (p: string): number => (isPlan(p) ? PLAN_MONTHLY_MISSIONS[p] : 0);
export const missionsRemaining = (plan: string, used: number): number => Math.max(0, planLimit(plan) - used);
