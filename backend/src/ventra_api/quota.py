"""Plan limits (hypotheses from the blueprint; keep in config, never trust frontend-supplied values)."""
PLAN_MONTHLY_MISSIONS = {"free": 5, "pro": 50, "team": 200}
PLAN_PRICE_IDR = {"free": 0, "pro": 50000, "team": 100000}


def missions_remaining(plan: str, used: int) -> int:
    return max(0, PLAN_MONTHLY_MISSIONS.get(plan, 0) - used)
