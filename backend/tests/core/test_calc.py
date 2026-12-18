from decimal import Decimal as D
import pytest
from ventra_core import calc


def test_break_even_rounds_up():
    assert calc.break_even_units(1000, 30) == 34          # 33.33 -> 34
    assert calc.break_even_units(900, 30) == 30           # exact stays exact


def test_break_even_requires_positive_contribution():
    with pytest.raises(ValueError):
        calc.break_even_units(1000, 0)


def test_margin_is_gross_not_net():
    assert calc.gross_margin_pct(100, 60) == D("40")
    with pytest.raises(ValueError):
        calc.gross_margin_pct(0, 0)


def test_procurement_landed_capital():
    p = calc.procurement_total(25000, 100)
    assert p == D("2500000")
    assert calc.landed_cost(p, shipping=150000, other=50000) == D("2700000")
    assert calc.startup_capital(2500000, setup=500000, packaging=100000, operating_reserve=400000) == D("3500000")


def test_negative_inputs_rejected():
    with pytest.raises(ValueError):
        calc.procurement_total(-1, 5)


def test_total_cost_unknown_shipping_is_flagged_not_zeroed():
    r = calc.total_estimated_cost(1000000, shipping=None)
    assert r["total"] == D("1000000") and r["is_minimum_estimate"] and r["unknown_components"] == ["shipping", "fees"]
    r2 = calc.total_estimated_cost(1000000, shipping=20000, fees=0)
    assert r2["total"] == D("1020000") and not r2["is_minimum_estimate"]


def test_scenario_reproducible_and_contains_inputs():
    s = calc.scenario(100000, 60000, 65000, 700000, 40)
    assert s["gross_margin_pct"] == D("40")
    assert s["revenue"] == D("4000000")
    assert s["estimated_operating_profit"] == D("4000000") - D("2600000") - D("700000")
    assert s["break_even_units"] == 20                      # 700000 / 35000
    assert s["inputs"]["units_sold"] == D("40")
