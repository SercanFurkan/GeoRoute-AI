"""Phase 3 benchmark: four solver modes on the same frozen, directed local OSRM matrix.

Every algorithm in a scenario receives the same synthetic Ankara fixture, fleet,
constraints and road matrix. Savings are reported only between runs that serve
the identical delivery set under the same constraint regime; otherwise the
deltas stay null and the scope difference is shown instead. A second
"common scope" pass re-solves the intersection of assigned deliveries so that
like-for-like distances can still be compared.

    cd backend && GEOROUTE_ROUTING_URL=http://127.0.0.1:15001 GEOROUTE_ROAD_DATA_DATE=2024-02-16 \\
      PYTHONPATH=.:../scripts ../.local/backend-venv/bin/python ../scripts/benchmark.py \\
      --matrices ../.local/benchmark > ../docs/evidence/phase-3/benchmark.json
"""

import argparse
import gzip
import hashlib
import json
import os
import platform
import statistics
import subprocess
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter

import ortools

from data.generate_ankara import generate
from georoute_api.costs import ASSUMPTIONS, FORMULA, compare_estimates, estimate_fuel
from georoute_api.optimization import FIRST_SOLUTION, METAHEURISTIC, SOLUTION_LIMIT, InvalidSolution, solve
from georoute_api.routing import RoadNetwork, RoutingUnavailable

ALGORITHMS = ("sequential", "nearest", "cvrp", "vrptw")
# Same constraint regime (customer windows, capacity, shifts): savings may be compared.
WINDOWED = ("sequential", "nearest", "vrptw")
TIME_LIMITS = {10: 1, 50: 3, 100: 10, 500: 30}


def canonical(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def sha(value: object) -> str:
    return hashlib.sha256(canonical(value)).hexdigest()


def workspace(fixture: dict) -> dict:
    return {
        "depots": [{**fixture["depot"], **fixture["depot"]["location"]}],
        "deliveries": [{**item, **item["location"]} for item in fixture["deliveries"]],
        "vehicles": [
            {**item, "max_work_seconds": item["shift_end_seconds"] - item["shift_start_seconds"]}
            for item in fixture["vehicles"]
        ],
    }


def hardware() -> dict:
    def sysctl(name: str) -> str | None:
        try:
            return subprocess.run(["sysctl", "-n", name], capture_output=True, text=True, check=True).stdout.strip()
        except (OSError, subprocess.CalledProcessError):
            return None

    memory = sysctl("hw.memsize")
    return {
        "platform": platform.platform(), "machine": platform.machine(),
        "cpu": sysctl("machdep.cpu.brand_string") or platform.processor(),
        "logical_cpus": os.cpu_count(),
        "memory_gib": round(int(memory) / 2**30, 1) if memory else None,
        "python": platform.python_version(), "ortools": ortools.__version__,
    }


def git_revision() -> str | None:
    try:
        head = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain"], capture_output=True, text=True, check=True).stdout
        return head + ("+uncommitted" if dirty.strip() else "")
    except (OSError, subprocess.CalledProcessError):
        return None


def subset(snapshot: dict, distances: list, durations: list, keys: list, keep: set[str]) -> tuple:
    rows = [i for i, (kind, id_) in enumerate(keys) if kind == "depot" or id_ in keep]
    return (
        {**snapshot, "deliveries": [row for row in snapshot["deliveries"] if row["id"] in keep]},
        [[distances[i][j] for j in rows] for i in rows],
        [[durations[i][j] for j in rows] for i in rows],
        [keys[i] for i in rows],
    )


def measure(inputs: tuple, algorithm: str, limit: int, fuel: tuple[float, float]) -> dict:
    started = perf_counter()
    try:
        result = solve(*inputs, algorithm, limit)
    except InvalidSolution as error:
        return {"algorithm": algorithm, "status": "invalid_solution", "error": str(error)}
    wall_ms = round((perf_counter() - started) * 1000, 3)
    estimate = estimate_fuel(result["routes"], *fuel)
    violations = result["validation"]["violations"]
    return {
        "algorithm": algorithm,
        "constraint_regime": "capacity" if algorithm == "cvrp" else "time_windows",
        "status": result["status"],
        "solver_status": result["solver_status"],
        "solution_quality": result["solution_quality"],
        "assigned": len(result["assigned_ids"]),
        "unassigned": len(result["unassigned"]),
        "unassigned_reasons": dict(sorted(Counter(row["reason"] for row in result["unassigned"]).items())),
        "assigned_ids": result["assigned_ids"],
        "assigned_sha256": sha(result["assigned_ids"]),
        "route_signature_sha256": sha([[r["vehicle_id"], [s["delivery_id"] for s in r["stops"]]] for r in result["routes"]]),
        "constraint_violations": sum(violations.values()),
        "total_distance_m": result["total_distance_m"],
        "total_travel_seconds": result["total_travel_seconds"],
        "total_service_seconds": result["total_service_seconds"],
        "total_waiting_seconds": result["total_waiting_seconds"],
        "total_duration_seconds": result["total_duration_seconds"],
        "vehicles_used": result["utilization"]["vehicles_used"],
        "vehicles_available": result["utilization"]["vehicles_available"],
        "load_ratio_used_vehicles": result["utilization"]["load_ratio_used_vehicles"],
        "mean_work_utilization": (
            round(statistics.fmean(r["work_utilization"] for r in result["routes"]), 4) if result["routes"] else None
        ),
        "estimated_fuel_litres": estimate["total_fuel_litres"] if estimate else None,
        "estimated_fuel_cost_try": estimate["total_fuel_cost_try"] if estimate else None,
        "_estimate": estimate,
        "solver_runtime_ms": result["runtime_ms"],
        "wall_ms": wall_ms,
    }


def summarize(runs: list[dict]) -> dict:
    """Median and range of runtime; check that repeats returned identical routes."""
    valid = [run for run in runs if run["status"] != "invalid_solution"]
    if not valid:
        return {"status": "invalid_solution", "repeats": len(runs)}
    first = valid[0]
    runtimes = [run["solver_runtime_ms"] for run in valid]
    summary = {key: value for key, value in first.items() if not key.startswith("_") and key != "assigned_ids"}
    summary.pop("wall_ms")
    summary.update({
        "repeats": len(runs),
        "invalid_repeats": len(runs) - len(valid),
        "solver_runtime_ms": {
            "median": round(statistics.median(runtimes), 3), "min": min(runtimes), "max": max(runtimes),
        },
        "identical_routes_across_repeats": len({run["route_signature_sha256"] for run in valid}) == 1,
    })
    return summary


def compare(baseline: dict, candidate: dict) -> dict:
    """Candidate minus baseline, only with the identical delivery set and constraint regime."""
    same_set = baseline["assigned_ids"] == candidate["assigned_ids"]
    same_regime = baseline["constraint_regime"] == candidate["constraint_regime"]
    row = {
        "baseline": baseline["algorithm"], "candidate": candidate["algorithm"],
        "comparable": same_set and same_regime,
        "reason": None if same_regime and same_set else (
            "constraint_regime_changed" if not same_regime else "assigned_scope_changed"
        ),
        "added_assigned": len(set(candidate["assigned_ids"]) - set(baseline["assigned_ids"])),
        "removed_assigned": len(set(baseline["assigned_ids"]) - set(candidate["assigned_ids"])),
        "distance_delta_m": None, "distance_delta_percent": None,
        "duration_delta_seconds": None, "duration_delta_percent": None,
        "estimated_cost_savings": None,
    }
    if row["comparable"] and not baseline["total_distance_m"]:
        row.update({"comparable": False, "reason": "metrics_unavailable"})
    if row["comparable"]:
        delta = candidate["total_distance_m"] - baseline["total_distance_m"]
        duration = candidate["total_duration_seconds"] - baseline["total_duration_seconds"]
        row.update({
            "distance_delta_m": delta,
            "distance_delta_percent": round(100 * delta / baseline["total_distance_m"], 2),
            "duration_delta_seconds": duration,
            "duration_delta_percent": (
                round(100 * duration / baseline["total_duration_seconds"], 2)
                if baseline["total_duration_seconds"] else None
            ),
            "estimated_cost_savings": compare_estimates(baseline["_estimate"], candidate["_estimate"])[0],
        })
    return row


def run_cell(inputs: tuple, limit: int, repeats: int, fuel: tuple) -> tuple[dict, dict]:
    for algorithm in ALGORITHMS:  # Unrecorded warm-up so imports and allocators are hot.
        solve(*inputs, algorithm, limit)
    measured: dict[str, list[dict]] = {algorithm: [] for algorithm in ALGORITHMS}
    for repeat in range(repeats):
        offset = repeat % len(ALGORITHMS)
        for algorithm in ALGORITHMS[offset:] + ALGORITHMS[:offset]:
            measured[algorithm].append(measure(inputs, algorithm, limit, fuel))
    firsts = {algorithm: runs[0] for algorithm, runs in measured.items()}
    return {algorithm: summarize(runs) for algorithm, runs in measured.items()}, firsts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--sizes", type=int, nargs="+", default=[10, 50, 100, 500], choices=sorted(TIME_LIMITS))
    parser.add_argument("--seed", type=int, default=20261211)
    parser.add_argument("--repeats", type=int, default=3)
    parser.add_argument("--fuel-l-per-100-km", type=float, default=12.0)
    parser.add_argument("--fuel-price-try-per-l", type=float, default=45.0)
    parser.add_argument("--matrices", type=Path, help="Directory for frozen gzip matrices (read and compared).")
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("--repeats must be positive")
    network = RoadNetwork.from_env()
    if network is None:
        parser.error("Local GEOROUTE_ROUTING_URL and GEOROUTE_ROAD_DATA_DATE are required")
    fuel = (args.fuel_l_per_100_km, args.fuel_price_try_per_l)

    scenarios = []
    for count in args.sizes:
        fixture = generate(count, args.seed)
        snapshot = workspace(fixture)
        keys = [("depot", item["id"]) for item in snapshot["depots"]] + [
            ("delivery", item["id"]) for item in snapshot["deliveries"]
        ]
        points = [(item["longitude"], item["latitude"]) for item in snapshot["depots"] + snapshot["deliveries"]]
        limit = TIME_LIMITS[count]
        scenario = {
            "dataset_id": f"ankara-synthetic-{count}-seed-{args.seed}",
            "deliveries": count, "vehicles": len(snapshot["vehicles"]),
            "fleet_capacity_units": sum(v["capacity_units"] for v in snapshot["vehicles"]),
            "requested_demand_units": sum(d["demand_units"] for d in snapshot["deliveries"]),
            "fixture_sha256": sha(fixture), "time_limit_seconds": limit,
        }
        scenarios.append(scenario)
        started = perf_counter()
        try:
            distances, durations = network.matrix(points)
        except RoutingUnavailable as error:
            scenario.update({"status": "matrix_failed", "reason": str(error)})
            continue
        matrix = canonical({"node_keys": keys, "distances": distances, "durations": durations})
        scenario.update({
            "matrix_sha256": hashlib.sha256(matrix).hexdigest(),
            "matrix_ms": round((perf_counter() - started) * 1000, 2),
            "matrix_points": len(keys),
            "unreachable_cells": sum(cell is None for row in distances for cell in row),
        })
        if args.matrices:
            frozen = args.matrices / f"ankara-{count}-{args.seed}.json.gz"
            if frozen.exists():
                scenario["matches_frozen_matrix"] = gzip.decompress(frozen.read_bytes()) == matrix
            else:
                args.matrices.mkdir(parents=True, exist_ok=True)
                frozen.write_bytes(gzip.compress(matrix, mtime=0))

        inputs = (snapshot, distances, durations, keys)
        scenario["algorithms"], firsts = run_cell(inputs, limit, args.repeats, fuel)
        if any(run["status"] == "invalid_solution" for run in firsts.values()):
            continue
        scenario["comparisons"] = [
            compare(firsts["sequential"], firsts[candidate]) for candidate in ("nearest", "vrptw", "cvrp")
        ]
        # Like-for-like pass: deliveries that every windowed method assigned.
        common = set.intersection(*(set(firsts[a]["assigned_ids"]) for a in WINDOWED))
        if not common:
            scenario["common_scope"] = {"deliveries": 0, "status": "empty"}
            continue
        common_inputs = subset(snapshot, distances, durations, keys, common)
        common_runs = {a: measure(common_inputs, a, limit, fuel) for a in WINDOWED}
        scenario["common_scope"] = {
            "deliveries": len(common),
            "assigned_sha256": sha(sorted(common)),
            "algorithms": {a: summarize([run]) for a, run in common_runs.items()},
            "comparisons": [
                compare(common_runs["sequential"], common_runs[c]) for c in ("nearest", "vrptw")
            ],
        }

    print(json.dumps({
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "code_revision": git_revision(),
        "hardware": hardware(),
        "road_source": {
            "provider": "osrm", "algorithm": "mld", "profile": "car", "data_date": network.data_date,
            "graph_id": os.getenv("GEOROUTE_ROAD_GRAPH_ID"), "traffic": "not_used",
            "units": {"distance": "m", "duration": "s"},
        },
        "dataset": {
            "generator": "scripts/data/generate_ankara.py", "seed": args.seed, "label": "synthetic",
            "service_date": "2026-12-14", "timezone": "Europe/Istanbul",
        },
        "solver_configuration": {
            "first_solution_strategy": FIRST_SOLUTION, "local_search_metaheuristic": METAHEURISTIC,
            "lns_operators": "disabled", "solution_limit": SOLUTION_LIMIT,
            "time_limits_seconds": {str(k): v for k, v in TIME_LIMITS.items() if k in args.sizes},
            "budget_split": "mandatory pass 1/3, partial-coverage recovery uses the remainder",
            "objective": "distance", "warmup_runs_per_algorithm": 1, "repeats": args.repeats,
        },
        "fuel_assumptions": {
            "kind": "estimate", "measured": False, "fuel_l_per_100_km": fuel[0], "fuel_price_try_per_l": fuel[1],
            "note": "Illustrative planning assumption, not a measured or market price.",
            "formula": FORMULA, "assumptions": list(ASSUMPTIONS),
        },
        "scenarios": scenarios,
    }, ensure_ascii=False, indent=1, default=lambda value: None))


if __name__ == "__main__":
    main()
