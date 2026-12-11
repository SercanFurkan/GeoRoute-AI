import pytest

from georoute_api.optimization import solve


ALGORITHMS = ("sequential", "nearest", "cvrp", "vrptw")


def delivery(delivery_id="d", **overrides):
    return {
        "id": delivery_id,
        "demand_units": 2,
        "service_seconds": 5,
        "window_start_seconds": 0,
        "window_end_seconds": 100,
        **overrides,
    }


def vehicle(vehicle_id="v", **overrides):
    return {
        "id": vehicle_id,
        "start_depot_id": "a",
        "end_depot_id": "b",
        "capacity_units": 5,
        "shift_start_seconds": 0,
        "shift_end_seconds": 100,
        "max_work_seconds": 100,
        **overrides,
    }


def scenario(deliveries, vehicles, arcs):
    depot_ids = sorted(
        {v[endpoint] for v in vehicles for endpoint in ("start_depot_id", "end_depot_id")}
    )
    snapshot = {
        "revision": 1,
        "depots": [{"id": depot_id} for depot_id in depot_ids],
        "vehicles": vehicles,
        "deliveries": deliveries,
    }
    keys = [("delivery", d["id"]) for d in reversed(deliveries)]
    keys.extend(("depot", depot_id) for depot_id in depot_ids)
    distances, durations = [], []
    for source in keys:
        row = [arcs.get((source, target), (0, 0) if source == target else (None, None)) for target in keys]
        distances.append([cost[0] for cost in row])
        durations.append([cost[1] for cost in row])
    return snapshot, distances, durations, keys


@pytest.mark.parametrize("algorithm", ALGORITHMS)
def test_directed_depot_legs_and_canonical_waiting(algorithm):
    inputs = scenario(
        [delivery(window_start_seconds=30, window_end_seconds=30)],
        [vehicle(shift_start_seconds=10, max_work_seconds=90)],
        {
            (("depot", "a"), ("delivery", "d")): (80, 12),
            (("delivery", "d"), ("depot", "b")): (130, 23),
        },
    )

    result = solve(*inputs, algorithm, 1)
    service_start = 22 if algorithm == "cvrp" else 30
    assert result["status"] == "complete"
    if algorithm in {"cvrp", "vrptw"}:
        assert result["mandatory_solver_status"] == result["solver_status"]
    else:
        assert result["mandatory_solver_status"] is None
    assert result["recovery_solver_status"] is None
    assert result["assigned_ids"] == result["requested_ids"] == ["d"]
    assert result["unassigned"] == []
    assert result["total_distance_m"] == 210
    assert result["total_travel_seconds"] == 35
    assert result["total_service_seconds"] == 5
    assert result["total_duration_seconds"] == service_start + 5 + 23 - 10
    route, = result["routes"]
    assert route == {
        "vehicle_id": "v",
        "start_depot_id": "a",
        "end_depot_id": "b",
        "stops": [{
            "delivery_id": "d",
            "arrival_seconds": 22,
            "service_start_seconds": service_start,
            "departure_seconds": service_start + 5,
        }],
        "distance_m": 210,
        "travel_seconds": 35,
        "service_seconds": 5,
        "waiting_seconds": service_start - 22,
        "duration_seconds": service_start + 5 + 23 - 10,
        "departure_seconds": 10,
        "return_seconds": service_start + 5 + 23,
        "work_limit_seconds": 90,
        "load_units": 2,
        "capacity_units": 5,
        "load_utilization": 0.4,
        "work_utilization": round((service_start + 5 + 23 - 10) / 90, 4),
        "geometry": None,
        "fuel_litres": None,
        "fuel_cost_try": None,
    }


@pytest.mark.parametrize("algorithm", ALGORITHMS)
@pytest.mark.parametrize(
    ("overrides", "outbound", "inbound", "work", "reason"),
    [
        ({"demand_units": 6}, (50, 10), (50, 10), 100, "capacity_exceeded"),
        ({}, (50, 10), (None, None), 100, "unreachable"),
        ({}, (50, 30), (50, 30), 64, "work_limit_exceeded"),
    ],
)
def test_proves_individual_assignment_limits(algorithm, overrides, outbound, inbound, work, reason):
    inputs = scenario(
        [delivery(**overrides)],
        [vehicle(max_work_seconds=work)],
        {
            (("depot", "a"), ("delivery", "d")): outbound,
            (("delivery", "d"), ("depot", "b")): inbound,
        },
    )
    result = solve(*inputs, algorithm, 1)
    assert result["status"] == "partial"
    assert result["routes"] == []
    assert result["assigned_ids"] == []
    assert result["unassigned"] == [{"delivery_id": "d", "reason": reason}]


def test_windows_apply_to_vrptw_only_among_or_tools_modes():
    inputs = scenario(
        [delivery(window_start_seconds=5, window_end_seconds=11)],
        [vehicle()],
        {
            (("depot", "a"), ("delivery", "d")): (80, 12),
            (("delivery", "d"), ("depot", "b")): (130, 23),
        },
    )
    assert solve(*inputs, "cvrp", 1)["assigned_ids"] == ["d"]
    result = solve(*inputs, "vrptw", 1)
    assert result["unassigned"] == [{"delivery_id": "d", "reason": "time_window_infeasible"}]
    assert result["solver_status"].startswith("ROUTING_")


def test_sequential_respects_input_order_and_nearest_uses_id_for_distance_ties():
    ids = ("c", "a", "b")
    arcs = {(('depot', 'a'), ('delivery', i)): (10, 1) for i in ids}
    arcs.update({(('delivery', i), ('delivery', j)): (10, 1) for i in ids for j in ids if i != j})
    arcs.update({(('delivery', i), ('depot', 'b')): (10, 1) for i in ids})
    inputs = scenario([delivery(i, demand_units=1) for i in ids], [vehicle()], arcs)

    sequential = solve(*inputs, "sequential", 1)
    nearest = solve(*inputs, "nearest", 1)
    assert [s["delivery_id"] for s in sequential["routes"][0]["stops"]] == ["c", "a", "b"]
    assert [s["delivery_id"] for s in nearest["routes"][0]["stops"]] == ["a", "b", "c"]


@pytest.mark.parametrize("algorithm", ("cvrp", "vrptw"))
def test_optional_visits_favor_coverage_even_over_expensive_legs(algorithm):
    inputs = scenario(
        [delivery("a"), delivery("d")],
        [vehicle()],
        {
            (("depot", "a"), ("delivery", "a")): (10, 1),
            (("delivery", "a"), ("delivery", "d")): (10_000, 1),
            (("delivery", "d"), ("depot", "b")): (80, 1),
        },
    )

    result = solve(*inputs, algorithm, 1)
    assert result["assigned_ids"] == ["a", "d"]
    assert result["total_distance_m"] == 10_090


@pytest.mark.parametrize("algorithm", ("cvrp", "vrptw"))
def test_unreachable_visit_does_not_block_a_feasible_directed_chain(algorithm):
    inputs = scenario(
        [delivery("first"), delivery("second"), delivery("isolated")],
        [vehicle()],
        {
            (("depot", "a"), ("delivery", "first")): (10, 1),
            (("delivery", "first"), ("delivery", "second")): (20, 1),
            (("delivery", "second"), ("depot", "b")): (30, 1),
        },
    )

    result = solve(*inputs, algorithm, 1)
    assert result["solver_status"].startswith("ROUTING_")
    assert result["status"] == "partial"
    assert result["assigned_ids"] == ["first", "second"]
    assert result["unassigned"] == [{"delivery_id": "isolated", "reason": "unreachable"}]


def test_aggregate_capacity_does_not_invent_a_reason_for_any_specific_stop():
    inputs = scenario(
        [delivery("c"), delivery("d")],
        [vehicle(capacity_units=2)],
        {
            (("depot", "a"), ("delivery", "c")): (10, 1),
            (("depot", "a"), ("delivery", "d")): (20, 1),
            (("delivery", "c"), ("depot", "b")): (20, 1),
            (("delivery", "d"), ("depot", "b")): (10, 1),
        },
    )
    result = solve(*inputs, "vrptw", 1)
    assert len(result["assigned_ids"]) == 1
    assert result["mandatory_solver_status"] in {"ROUTING_FAIL", "ROUTING_INFEASIBLE", "ROUTING_FAIL_TIMEOUT"}
    assert result["recovery_solver_status"] == result["solver_status"]
    unassigned_id, = set(result["requested_ids"]) - set(result["assigned_ids"])
    assert result["unassigned"] == [{"delivery_id": unassigned_id, "reason": "unknown"}]


def test_rejects_inconsistent_arc_reachability():
    inputs = scenario(
        [delivery()], [vehicle()], {(("depot", "a"), ("delivery", "d")): (None, 12)}
    )
    with pytest.raises(ValueError, match="matrix"):
        solve(*inputs, "vrptw", 1)
