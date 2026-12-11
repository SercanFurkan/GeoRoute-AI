"""Phase 3 engine coverage: fleets, constraints, objectives, validation and OR-Tools stability."""

import subprocess
import sys
from pathlib import Path

import pytest

from georoute_api import optimization
from georoute_api.costs import compare_estimates, estimate_fuel
from georoute_api.optimization import InvalidSolution, solve
from georoute_api.runs import compare_runs
from tests.test_optimization import ALGORITHMS, delivery, scenario, vehicle


def star(ids, *, depot_leg=(100, 10), between=(100, 10)):
    """Every directed arc between the depots and the given deliveries exists."""
    arcs = {}
    for i in ids:
        arcs[("depot", "a"), ("delivery", i)] = depot_leg
        arcs[("delivery", i), ("depot", "b")] = depot_leg
        for j in ids:
            if i != j:
                arcs[("delivery", i), ("delivery", j)] = between
    return arcs


def assert_consistent(result):
    stops = [stop["delivery_id"] for route in result["routes"] for stop in route["stops"]]
    assert len(stops) == len(set(stops)), "an assigned delivery appears more than once"
    assert sorted(stops) == result["assigned_ids"]
    unassigned = {row["delivery_id"] for row in result["unassigned"]}
    assert not unassigned & set(stops)
    assert unassigned | set(stops) == set(result["requested_ids"])
    assert result["validation"]["passed"]
    assert not any(result["validation"]["violations"].values())
    for route in result["routes"]:
        assert route["load_units"] <= route["capacity_units"]
        assert route["duration_seconds"] <= route["work_limit_seconds"]
        assert route["duration_seconds"] == (
            route["travel_seconds"] + route["service_seconds"] + route["waiting_seconds"]
        )
        assert route["return_seconds"] == route["departure_seconds"] + route["duration_seconds"]


@pytest.mark.parametrize("algorithm", ALGORITHMS)
def test_multiple_vehicles_split_capacity_and_return_to_depot(algorithm):
    ids = ["d1", "d2", "d3", "d4"]
    inputs = scenario(
        [delivery(i, demand_units=3) for i in ids],
        [vehicle("v1", capacity_units=6, shift_end_seconds=1000, max_work_seconds=1000),
         vehicle("v2", capacity_units=6, shift_end_seconds=1000, max_work_seconds=1000)],
        star(ids),
    )
    result = solve(*inputs, algorithm, 1)
    assert result["status"] == "complete"
    assert len(result["routes"]) == 2
    assert result["utilization"]["vehicles_used"] == 2
    assert result["utilization"]["load_ratio_fleet"] == 1.0
    for route in result["routes"]:
        assert route["end_depot_id"] == "b" and len(route["stops"]) == 2
    assert_consistent(result)


@pytest.mark.parametrize("algorithm", ALGORITHMS)
def test_conflicting_time_windows_leave_one_delivery_unassigned(algorithm):
    # Both deliveries must start exactly at t=20 and one vehicle cannot serve both.
    ids = ["early", "late"]
    inputs = scenario(
        [delivery(i, window_start_seconds=20, window_end_seconds=20) for i in ids],
        [vehicle()],
        star(ids, depot_leg=(50, 10), between=(50, 10)),
    )
    result = solve(*inputs, algorithm, 1)
    if algorithm == "cvrp":
        assert result["status"] == "complete"  # CVRP deliberately ignores customer windows.
    else:
        assert result["status"] == "partial"
        assert len(result["assigned_ids"]) == 1
        # Each stop is individually feasible, so no specific reason is invented.
        assert [row["reason"] for row in result["unassigned"]] == ["unknown"]
    assert_consistent(result)


def test_empty_and_duplicate_inputs_are_rejected():
    with pytest.raises(ValueError):
        solve(*scenario([], [vehicle()], {}), "vrptw", 1)
    with pytest.raises(ValueError):
        solve(*scenario([delivery()], [], {}), "vrptw", 1)
    snapshot, distances, durations, keys = scenario([delivery("d")], [vehicle()], star(["d"]))
    snapshot["deliveries"].append(delivery("d"))
    with pytest.raises(ValueError, match="snapshot"):
        solve(snapshot, distances, durations, keys, "vrptw", 1)


@pytest.mark.parametrize(("algorithm", "limit", "objective"), [
    ("vrptw", 0, "distance"), ("vrptw", 61, "distance"), ("vrptw", 1.5, "distance"),
    ("genetic", 1, "distance"), ("vrptw", 1, "fuel"),
])
def test_invalid_algorithm_limit_and_objective(algorithm, limit, objective):
    inputs = scenario([delivery()], [vehicle()], star(["d"]))
    with pytest.raises(ValueError):
        solve(*inputs, algorithm, limit, objective)


@pytest.mark.parametrize("algorithm", ("nearest", "cvrp", "vrptw"))
def test_objective_selects_shorter_distance_or_shorter_duration(algorithm):
    # Visiting x first is shorter in metres, y first is shorter in seconds.
    arcs = {
        (("depot", "a"), ("delivery", "x")): (10, 50), (("depot", "a"), ("delivery", "y")): (40, 5),
        (("delivery", "x"), ("delivery", "y")): (10, 50), (("delivery", "y"), ("delivery", "x")): (40, 5),
        (("delivery", "x"), ("depot", "b")): (10, 5), (("delivery", "y"), ("depot", "b")): (10, 50),
    }
    inputs = scenario([delivery(i, window_end_seconds=400) for i in "xy"], [vehicle(shift_end_seconds=500, max_work_seconds=500)], arcs)
    by_distance = solve(*inputs, algorithm, 1, "distance")
    by_duration = solve(*inputs, algorithm, 1, "duration")
    assert [s["delivery_id"] for s in by_distance["routes"][0]["stops"]] == ["x", "y"]
    assert [s["delivery_id"] for s in by_duration["routes"][0]["stops"]] == ["y", "x"]
    assert by_distance["total_distance_m"] < by_duration["total_distance_m"]
    assert by_duration["total_travel_seconds"] < by_distance["total_travel_seconds"]
    assert by_duration["objective"] == "duration"


def test_solver_time_limit_and_search_configuration_are_recorded():
    ids = [f"d{i:02}" for i in range(12)]
    inputs = scenario([delivery(i, demand_units=1) for i in ids],
                      [vehicle(capacity_units=20, shift_end_seconds=5000, max_work_seconds=5000)], star(ids))
    result = solve(*inputs, "vrptw", 2)
    assert result["time_limit_seconds"] == 2
    assert result["search"]["time_limit_ms"] == 2000 and result["search"]["mandatory_budget_ms"] == 666
    assert result["search"]["first_solution_strategy"] == "PATH_CHEAPEST_ARC"
    assert result["runtime_ms"] < 2000 + 1000
    assert result["solution_quality"] in {"feasible", "proven_optimal"}
    assert_consistent(result)


def test_optimality_is_claimed_only_from_solver_evidence():
    quality = optimization._solution_quality
    assert quality("vrptw", "ROUTING_OPTIMAL", True) == "proven_optimal"
    assert quality("vrptw", "ROUTING_SUCCESS", True) == "feasible"
    assert quality("cvrp", "ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED", True) == "feasible"
    assert quality("nearest", "HEURISTIC_COMPLETE", True) == "heuristic"
    assert quality("vrptw", "ROUTING_FAIL_TIMEOUT", False) == "none"


def test_independent_audit_counts_each_violation_kind():
    inputs = scenario(
        [delivery("x", demand_units=4, window_end_seconds=5), delivery("y", demand_units=4)],
        [vehicle(max_work_seconds=30)],
        {(("depot", "a"), ("delivery", "x")): (10, 10), (("delivery", "x"), ("depot", "b")): (10, 10)},
    )
    problem = optimization._problem(*inputs, "vrptw", "distance")
    _, _, violations = optimization._audit_routes(problem, {"v": ["x", "y", "x", "ghost"], "other": []})
    assert violations == {
        "unknown_vehicle": 1, "unknown_delivery": 1, "duplicate_delivery": 1, "empty_route": 0,
        "unreachable_arc": 2, "capacity": 1, "time_window": 1, "work_limit": 0,
    }
    with pytest.raises(InvalidSolution, match="capacity=1"):
        optimization._validate_routes(problem, {"v": ["x", "y"]})


def test_fuel_estimate_formula_and_savings_require_equal_assumptions():
    routes = [{"distance_m": 150_000}, {"distance_m": 50_000}]
    estimate = estimate_fuel(routes, 12.5, 44.0)
    assert [r["fuel_litres"] for r in routes] == [18.75, 6.25]
    assert estimate["total_fuel_litres"] == 25.0 and estimate["total_fuel_cost_try"] == 1100.0
    assert estimate["kind"] == "estimate" and estimate["measured"] is False
    assert estimate_fuel([{"distance_m": 1}], None, None) is None
    cheaper = estimate_fuel([{"distance_m": 100_000}], 12.5, 44.0)
    savings, reason = compare_estimates(estimate, cheaper)
    assert reason is None and savings["estimated_cost_savings_try"] == 550.0
    assert savings["estimated_cost_savings_percent"] == 50.0
    assert compare_estimates(estimate, estimate_fuel([{"distance_m": 1}], 10, 44.0)) == (None, "fuel_assumptions_differ")
    assert compare_estimates(estimate, None) == (None, "fuel_assumptions_missing")


def record(assigned, distance, requested=("a", "b")):
    return {"status": "completed", "request": {"service_date": "2026-12-14"}, "result": {
        "requested_ids": list(requested), "assigned_ids": list(assigned), "constraint_regime": "time_windows",
        "road_source": {"provider": "osrm"}, "matrix_summary": {"sha256": "m"}, "constraints_sha256": "c",
        "total_distance_m": distance, "total_duration_seconds": distance, "cost_estimate": None,
    }}


def test_comparison_withholds_savings_when_delivery_sets_differ():
    same = compare_runs(record(["a", "b"], 100), record(["a", "b"], 80))
    assert same["comparable"] and same["distance_delta_m"] == -20 and same["distance_delta_percent"] == -20
    assert same["cost_savings"] is None and same["cost_savings_reason"] == "fuel_assumptions_missing"
    differ = compare_runs(record(["a", "b"], 100), record(["a"], 50))
    assert not differ["comparable"] and differ["reason"] == "assigned_scope_changed"
    assert differ["distance_delta_m"] is None and differ["cost_savings"] is None
    assert differ["removed_assigned_ids"] == ["b"]


CRASH_PROBE = """
import threading
import georoute_api.optimization as o
from tests.test_optimization import delivery, scenario, vehicle
from tests.test_optimization_engine import star
result = o.solve(*scenario([delivery('x'), delivery('y')], [vehicle()], star(['x', 'y'])), 'vrptw', 1)
assert result['status'] == 'complete', result['status']
print('solved', result['solver_status'])
"""


@pytest.mark.parametrize("warning_mode", ["error", "error::DeprecationWarning", "always"])
def test_or_tools_native_import_and_solve_survive_strict_warning_modes(warning_mode):
    """Regression for the exit status 139 seen under `pytest -W error` (see optimization.py)."""
    completed = subprocess.run(
        [sys.executable, "-X", "faulthandler", "-W", warning_mode, "-c", CRASH_PROBE],
        cwd=Path(__file__).parents[1], capture_output=True, text=True, timeout=60,
    )
    assert completed.returncode == 0, completed.stderr[-2000:]
    assert "solved ROUTING_" in completed.stdout
