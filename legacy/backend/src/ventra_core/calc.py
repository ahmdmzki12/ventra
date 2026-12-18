"""StockMind / Calculation Service. All money uses Decimal. Inputs are validated, never guessed."""
from decimal import Decimal, ROUND_CEILING
from typing import Optional

D = Decimal


def _d(x) -> Decimal:
    return x if isinstance(x, Decimal) else Decimal(str(x))


def _nonneg(name: str, x) -> Decimal:
    v = _d(x)
    if v < 0:
        raise ValueError(f"{name} must be >= 0")
    return v


def procurement_total(unit_cost, quantity) -> Decimal:
    return _nonneg("unit_cost", unit_cost) * _nonneg("quantity", quantity)


def landed_cost(procurement, shipping=0, duties_taxes=0, other=0) -> Decimal:
    return sum((_nonneg(n, v) for n, v in
                [("procurement", procurement), ("shipping", shipping),
                 ("duties_taxes", duties_taxes), ("other", other)]), D(0))


def startup_capital(initial_inventory, setup=0, packaging=0, operating_reserve=0, other=0) -> Decimal:
    return sum((_nonneg(n, v) for n, v in
                [("initial_inventory", initial_inventory), ("setup", setup), ("packaging", packaging),
                 ("operating_reserve", operating_reserve), ("other", other)]), D(0))


def unit_contribution(selling_price, variable_cost_per_unit) -> Decimal:
    return _nonneg("selling_price", selling_price) - _nonneg("variable_cost_per_unit", variable_cost_per_unit)


def gross_profit_per_unit(selling_price, cogs_per_unit) -> Decimal:
    return _nonneg("selling_price", selling_price) - _nonneg("cogs_per_unit", cogs_per_unit)


def gross_margin_pct(selling_price, cogs_per_unit) -> Decimal:
    price = _nonneg("selling_price", selling_price)
    if price == 0:
        raise ValueError("selling_price must be > 0")
    return gross_profit_per_unit(price, cogs_per_unit) / price * 100


def break_even_units(fixed_costs, contribution_per_unit) -> int:
    """Fixed costs / contribution per unit, rounded UP to a whole unit."""
    fixed = _nonneg("fixed_costs", fixed_costs)
    contrib = _d(contribution_per_unit)
    if contrib <= 0:
        raise ValueError("contribution per unit must be > 0 to break even")
    return int((fixed / contrib).to_integral_value(rounding=ROUND_CEILING))


def revenue(selling_price, units_sold) -> Decimal:
    return _nonneg("selling_price", selling_price) * _nonneg("units_sold", units_sold)


def operating_profit(revenue_amount, variable_costs, fixed_costs) -> Decimal:
    """Estimated operating profit. NOT net profit: taxes, fees and returns are only included if the caller put them in."""
    return _d(revenue_amount) - _nonneg("variable_costs", variable_costs) - _nonneg("fixed_costs", fixed_costs)


def total_estimated_cost(price, shipping: Optional[object] = None, fees: Optional[object] = None) -> dict:
    """Smart Purchase total cost. Unknown shipping/fees are NOT assumed to be zero:
    the result is flagged as a minimum estimate."""
    total = _nonneg("price", price)
    unknown = []
    for name, v in (("shipping", shipping), ("fees", fees)):
        if v is None:
            unknown.append(name)
        else:
            total += _nonneg(name, v)
    return {"total": total, "is_minimum_estimate": bool(unknown), "unknown_components": unknown}


def scenario(selling_price, cogs_per_unit, variable_cost_per_unit, fixed_costs, units_sold) -> dict:
    """One reproducible scenario; store its inputs alongside the result."""
    contrib = unit_contribution(selling_price, variable_cost_per_unit)
    rev = revenue(selling_price, units_sold)
    var_total = _nonneg("variable_cost_per_unit", variable_cost_per_unit) * _nonneg("units_sold", units_sold)
    return {
        "inputs": {"selling_price": _d(selling_price), "cogs_per_unit": _d(cogs_per_unit),
                   "variable_cost_per_unit": _d(variable_cost_per_unit), "fixed_costs": _d(fixed_costs),
                   "units_sold": _d(units_sold)},
        "gross_margin_pct": gross_margin_pct(selling_price, cogs_per_unit),
        "revenue": rev,
        "estimated_operating_profit": operating_profit(rev, var_total, fixed_costs),
        "break_even_units": break_even_units(fixed_costs, contrib) if contrib > 0 else None,
    }
