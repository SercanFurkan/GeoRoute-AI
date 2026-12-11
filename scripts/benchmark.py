"""Run the four solver modes on the same frozen, directed local OSRM matrix."""

import argparse
import gzip
import hashlib
import json
import platform
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter

import ortools

from data.generate_ankara import generate
from georoute_api.optimization import solve
from georoute_api.routing import RoadNetwork, RoutingUnavailable

ALGORITHMS = ("sequential", "nearest", "cvrp", "vrptw")


def canonical(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def workspace(fixture: dict) -> dict:
    return {
        "depots": [{**fixture["depot"], **fixture["depot"]["location"]}],
        "deliveries": [{**item, **item["location"]} for item in fixture["deliveries"]],
        "vehicles": [
            {**item, "max_work_seconds": item["shift_end_seconds"] - item["shift_start_seconds"]}
            for item in fixture["vehicles"]
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sizes", type=int, nargs="+", default=[10, 50, 100, 500], choices=[10, 50, 100, 500])
    parser.add_argument("--seed", type=int, default=20261211)
    parser.add_argument("--repeats", type=int, default=1)
    parser.add_argument("--limit", type=int, default=5, choices=range(1, 61), metavar="1..60")
    parser.add_argument("--matrices", type=Path, help="Optional local directory for frozen gzip matrices.")
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("--repeats must be positive")
    network = RoadNetwork.from_env()
    if network is None:
        parser.error("Local GEOROUTE_ROUTING_URL and GEOROUTE_ROAD_DATA_DATE are required")

    scenarios = []
    for count in args.sizes:
        fixture = generate(count, args.seed)
        snapshot = workspace(fixture)
        locations = snapshot["depots"] + snapshot["deliveries"]
        node_keys = [("depot", item["id"]) for item in snapshot["depots"]] + [
            ("delivery", item["id"]) for item in snapshot["deliveries"]
        ]
        points = [(item["longitude"], item["latitude"]) for item in locations]
        scenario = {
            "deliveries": count,
            "vehicles": len(snapshot["vehicles"]),
            "fixture_sha256": hashlib.sha256(canonical(fixture)).hexdigest(),
        }
        scenarios.append(scenario)
        matrix_started = perf_counter()
        try:
            distances, durations = network.matrix(points)
        except RoutingUnavailable as error:
            scenario.update({"status": "matrix_failed", "reason": str(error)})
            continue
        matrix = canonical({"node_keys": node_keys, "distances": distances, "durations": durations})
        scenario.update({
            "matrix_sha256": hashlib.sha256(matrix).hexdigest(),
            "matrix_ms": round((perf_counter() - matrix_started) * 1000, 2),
            "runs": [],
        })
        if args.matrices:
            args.matrices.mkdir(parents=True, exist_ok=True)
            (args.matrices / f"ankara-{count}-{args.seed}.json.gz").write_bytes(gzip.compress(matrix, mtime=0))

        for repeat in range(args.repeats):
            offset = repeat % len(ALGORITHMS)
            for algorithm in ALGORITHMS[offset:] + ALGORITHMS[:offset]:
                result = solve(snapshot, distances, durations, node_keys, algorithm, args.limit)
                assigned = sorted(result["assigned_ids"])
                summary = {
                    key: result[key] for key in (
                        "status", "solver_status", "total_distance_m", "total_travel_seconds",
                        "total_service_seconds", "total_duration_seconds", "runtime_ms",
                    )
                }
                summary.update({
                    "repeat": repeat + 1,
                    "algorithm": algorithm,
                    "windows": algorithm != "cvrp",
                    "assigned": len(assigned),
                    "assigned_sha256": hashlib.sha256(canonical(assigned)).hexdigest(),
                    "unassigned": len(result["unassigned"]),
                    "constraint_violations": 0 if result["routes"] or result["total_distance_m"] == 0 else None,
                    "vehicles_used": len(result["routes"]),
                    "vehicle_utilization": [
                        [route["vehicle_id"], round(route["load_units"] / route["capacity_units"], 4)]
                        for route in result["routes"]
                    ],
                })
                scenario["runs"].append(summary)

    print(json.dumps({
        "captured_at": datetime.now(timezone.utc).isoformat(),
        "platform": platform.platform(),
        "python": platform.python_version(),
        "ortools": ortools.__version__,
        "source": "local-osrm-mld-car",
        "road_data_date": network.data_date,
        "traffic": "not_used",
        "seed": args.seed,
        "time_limit_seconds": args.limit,
        "scenarios": scenarios,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
