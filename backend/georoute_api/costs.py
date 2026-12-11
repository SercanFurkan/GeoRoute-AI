"""Transparent fuel and cost estimates from planned road distance.

These are planning estimates, never measured operational costs: they assume a
constant consumption rate per vehicle and ignore load, gradient, idling, traffic
and driver behaviour. Every value is derived from the frozen route distance.
"""

FORMULA = {
    "fuel_litres": "distance_m / 100000 * fuel_l_per_100_km",
    "fuel_cost_try": "fuel_litres * fuel_price_try_per_l",
}
ASSUMPTIONS = (
    "constant_consumption_per_100_km",
    "single_fuel_price",
    "planned_road_distance_only",
    "no_load_gradient_idle_or_traffic_effects",
)


def estimate_fuel(routes: list[dict], fuel_l_per_100_km: float | None, fuel_price_try_per_l: float | None) -> dict | None:
    """Set per-route estimates in place and return the run-level estimate, or None without inputs."""
    if fuel_l_per_100_km is None or fuel_price_try_per_l is None:
        return None
    total_litres = 0.0
    for route in routes:
        litres = route["distance_m"] / 100_000 * fuel_l_per_100_km
        total_litres += litres
        route["fuel_litres"] = round(litres, 3)
        route["fuel_cost_try"] = round(litres * fuel_price_try_per_l, 2)
    return {
        "kind": "estimate",
        "measured": False,
        "basis": "planned_road_distance_m",
        "formula": FORMULA,
        "assumptions": list(ASSUMPTIONS),
        "currency": "TRY",
        "fuel_l_per_100_km": fuel_l_per_100_km,
        "fuel_price_try_per_l": fuel_price_try_per_l,
        "total_fuel_litres": round(total_litres, 3),
        "total_fuel_cost_try": round(total_litres * fuel_price_try_per_l, 2),
    }


def compare_estimates(baseline: dict | None, candidate: dict | None) -> tuple[dict | None, str | None]:
    """Estimated savings (baseline − candidate) only under identical fuel assumptions."""
    if baseline is None or candidate is None:
        return None, "fuel_assumptions_missing"
    keys = ("fuel_l_per_100_km", "fuel_price_try_per_l", "basis")
    if any(baseline.get(key) != candidate.get(key) for key in keys):
        return None, "fuel_assumptions_differ"
    litres = baseline["total_fuel_litres"] - candidate["total_fuel_litres"]
    cost = baseline["total_fuel_cost_try"] - candidate["total_fuel_cost_try"]
    return {
        "kind": "estimate",
        "measured": False,
        "estimated_fuel_savings_litres": round(litres, 3),
        "estimated_cost_savings_try": round(cost, 2),
        "estimated_cost_savings_percent": (
            round(100 * cost / baseline["total_fuel_cost_try"], 3) if baseline["total_fuel_cost_try"] else None
        ),
    }, None
