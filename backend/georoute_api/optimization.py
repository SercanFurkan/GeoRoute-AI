"""Plan directed trips from a frozen workspace and validate every returned route."""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from functools import cache
from heapq import heappop, heappush
from time import perf_counter_ns
from warnings import catch_warnings, filterwarnings

from ortools.util import optional_boolean_pb2

# OR-Tools 9.15's SWIG extension can crash during import if these warnings raise.
with catch_warnings():
    filterwarnings(
        "ignore",
        message=r"^builtin type (SwigPyPacked|SwigPyObject|swigvarlink) has no __module__ attribute$",
        category=DeprecationWarning,
    )
    from ortools.constraint_solver import pywrapcp, routing_enums_pb2


Matrix = Sequence[Sequence[int | None]]
NodeKey = tuple[str, str]
ALGORITHMS = {"sequential", "nearest", "cvrp", "vrptw"}


class InvalidSolution(RuntimeError):
    """The solver produced a route that failed independent validation."""


@dataclass(frozen=True, slots=True)
class _Delivery:
    id: str
    node: int
    demand: int
    service: int
    opens: int
    closes: int


@dataclass(frozen=True, slots=True)
class _Vehicle:
    id: str
    start_depot_id: str
    end_depot_id: str
    start_node: int
    end_node: int
    capacity: int
    starts_at: int
    returns_by: int


@dataclass(frozen=True, slots=True)
class _Problem:
    deliveries: dict[str, _Delivery]
    vehicles: list[_Vehicle]
    distances: Matrix
    durations: Matrix
    enforce_windows: bool


@dataclass(frozen=True, slots=True)
class _Tail:
    node: int
    departure: int
    load: int = 0


def _validate_costs(distances: Matrix, durations: Matrix, size: int) -> None:
    if len(distances) != size or len(durations) != size:
        raise ValueError("Invalid matrix dimensions.")
    for i, (distance_row, duration_row) in enumerate(zip(distances, durations, strict=True)):
        if len(distance_row) != size or len(duration_row) != size:
            raise ValueError("Invalid matrix row dimensions.")
        for j, (distance, duration) in enumerate(zip(distance_row, duration_row, strict=True)):
            if distance is None and duration is None:
                continue
            if (
                type(distance) is not int or type(duration) is not int
                or not 0 <= distance < 2**53 or not 0 <= duration < 2**53
                or (i == j and (distance != 0 or duration != 0))
            ):
                raise ValueError("Invalid directed matrix costs.")


def _problem(snapshot: dict, distances: Matrix, durations: Matrix, keys: list[NodeKey], algorithm: str) -> _Problem:
    records = snapshot["deliveries"]
    fleet = snapshot["vehicles"]
    depot_ids = {row["id"] for row in snapshot["depots"]}
    delivery_ids = {row["id"] for row in records}
    vehicle_ids = {row["id"] for row in fleet}
    if not records or not fleet or len(delivery_ids) != len(records) or len(vehicle_ids) != len(fleet):
        raise ValueError("Invalid workspace snapshot.")

    _validate_costs(distances, durations, len(keys))
    matrix_index = {key: i for i, key in enumerate(keys)}
    required_keys = {("delivery", delivery_id) for delivery_id in delivery_ids}
    required_keys.update(
        ("depot", row[endpoint]) for row in fleet for endpoint in ("start_depot_id", "end_depot_id")
    )
    allowed_keys = {("delivery", delivery_id) for delivery_id in delivery_ids}
    allowed_keys.update(("depot", depot_id) for depot_id in depot_ids)
    if len(matrix_index) != len(keys) or not required_keys <= matrix_index.keys() <= allowed_keys:
        raise ValueError("Invalid matrix location keys.")

    deliveries = {
        row["id"]: _Delivery(
            row["id"], matrix_index["delivery", row["id"]], row["demand_units"],
            row["service_seconds"], row["window_start_seconds"], row["window_end_seconds"],
        )
        for row in records
    }
    vehicles = [
        _Vehicle(
            row["id"], row["start_depot_id"], row["end_depot_id"],
            matrix_index["depot", row["start_depot_id"]], matrix_index["depot", row["end_depot_id"]],
            row["capacity_units"], row["shift_start_seconds"],
            min(row["shift_end_seconds"], row["shift_start_seconds"] + row["max_work_seconds"]),
        )
        for row in sorted(fleet, key=lambda row: row["id"])
    ]
    return _Problem(deliveries, vehicles, distances, durations, algorithm != "cvrp")


def _visit(problem: _Problem, vehicle: _Vehicle, tail: _Tail, delivery: _Delivery) -> tuple[_Tail, int, int] | None:
    transit = problem.durations[tail.node][delivery.node]
    load = tail.load + delivery.demand
    if transit is None or load > vehicle.capacity:
        return None
    arrival = tail.departure + transit
    start = max(arrival, delivery.opens) if problem.enforce_windows else arrival
    departure = start + delivery.service
    if departure > vehicle.returns_by or (problem.enforce_windows and start > delivery.closes):
        return None
    return _Tail(delivery.node, departure, load), arrival, start


def _return_to_depot(problem: _Problem, vehicle: _Vehicle, tail: _Tail) -> int | None:
    transit = problem.durations[tail.node][vehicle.end_node]
    if transit is not None and tail.departure + transit <= vehicle.returns_by:
        return tail.departure + transit
    return None


def _baseline(problem: _Problem, algorithm: str) -> dict[str, list[str]]:
    pending = list(problem.deliveries)
    routes = {}
    for vehicle in problem.vehicles:
        tail = _Tail(vehicle.start_node, vehicle.starts_at)
        stops = []
        while pending:
            if algorithm == "nearest":
                row = problem.distances[tail.node]
                candidates = sorted(
                    (row[problem.deliveries[item].node], item)
                    for item in pending if row[problem.deliveries[item].node] is not None
                )
                order = (item for _, item in candidates)
            else:
                order = iter(pending)
            for delivery_id in order:
                visit = _visit(problem, vehicle, tail, problem.deliveries[delivery_id])
                if visit is None or _return_to_depot(problem, vehicle, visit[0]) is None:
                    continue
                tail = visit[0]
                stops.append(delivery_id)
                pending.remove(delivery_id)
                break
            else:
                break
        if stops:
            routes[vehicle.id] = stops
    return routes


def _solve_routing(
    problem: _Problem, budget_ms: int, *, allow_unassigned: bool
) -> tuple[dict[str, list[str]] | None, str]:
    deliveries = sorted(problem.deliveries.values(), key=lambda delivery: delivery.id)
    vehicles = problem.vehicles
    depot_nodes = sorted({node for vehicle in vehicles for node in (vehicle.start_node, vehicle.end_node)})
    nodes = [*depot_nodes, *(delivery.node for delivery in deliveries)]
    internal_node = {node: i for i, node in enumerate(nodes)}
    manager = pywrapcp.RoutingIndexManager(
        len(nodes), len(vehicles), [internal_node[v.start_node] for v in vehicles],
        [internal_node[v.end_node] for v in vehicles],
    )
    routing = pywrapcp.RoutingModel(manager)
    model_nodes = [nodes[manager.IndexToNode(i)] for i in range(manager.GetNumberOfIndices())]
    delivery_index = {manager.NodeToIndex(internal_node[d.node]): d for d in deliveries}
    starts = [routing.Start(i) for i in range(len(vehicles))]
    ends = [routing.End(i) for i in range(len(vehicles))]
    idle_end = dict(zip(starts, ends, strict=True))

    for source in range(routing.Size()):
        distance_row = problem.distances[model_nodes[source]]
        for target in (*delivery_index, *ends):
            if target != source and target != idle_end.get(source) and distance_row[model_nodes[target]] is None:
                routing.NextVar(source).RemoveValue(target)

    demand = {index: item.demand for index, item in delivery_index.items()}
    service = {index: item.service for index, item in delivery_index.items()}

    def arc_distance(source: int, target: int) -> int:
        if target == idle_end.get(source):
            return 0
        return problem.distances[model_nodes[source]][model_nodes[target]] or 0

    def arc_time(source: int, target: int) -> int:
        if target == idle_end.get(source):
            return 0
        transit = problem.durations[model_nodes[source]][model_nodes[target]] or 0
        return transit + service.get(source, 0)

    routing.SetArcCostEvaluatorOfAllVehicles(routing.RegisterTransitCallback(arc_distance))
    routing.AddDimensionWithVehicleCapacity(
        routing.RegisterUnaryTransitCallback(lambda index: demand.get(index, 0)),
        0, [vehicle.capacity for vehicle in vehicles], True, "Capacity",
    )
    horizon = max(vehicle.returns_by for vehicle in vehicles)
    if problem.enforce_windows:
        horizon = max(horizon, max((delivery.closes for delivery in deliveries), default=0))
    max_wait = max(vehicle.returns_by - vehicle.starts_at for vehicle in vehicles)
    routing.AddDimension(routing.RegisterTransitCallback(arc_time), max_wait, horizon, False, "Time")
    clock = routing.GetDimensionOrDie("Time")
    for vehicle, start, end in zip(vehicles, starts, ends, strict=True):
        clock.CumulVar(start).SetValue(vehicle.starts_at)
        clock.CumulVar(end).SetRange(vehicle.starts_at, vehicle.returns_by)

    max_arc = max((cost for row in problem.distances for cost in row if cost is not None), default=0)
    penalty = (len(deliveries) + len(vehicles)) * max_arc + 1
    if (len(deliveries) + 1) * penalty - 1 > 2**63 - 1:
        raise ValueError("Matrix costs exceed the safe solver objective range.")
    for index, delivery in delivery_index.items():
        if problem.enforce_windows:
            clock.CumulVar(index).SetRange(delivery.opens, delivery.closes)
        if allow_unassigned:
            routing.AddDisjunction([index], penalty)

    parameters = pywrapcp.DefaultRoutingSearchParameters()
    parameters.first_solution_strategy = routing_enums_pb2.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    parameters.local_search_metaheuristic = routing_enums_pb2.LocalSearchMetaheuristic.GREEDY_DESCENT
    parameters.use_cp = optional_boolean_pb2.BOOL_TRUE
    parameters.use_cp_sat = optional_boolean_pb2.BOOL_FALSE
    parameters.use_generalized_cp_sat = optional_boolean_pb2.BOOL_FALSE
    parameters.fallback_to_cp_sat_size_threshold = 0
    operators = parameters.local_search_operators
    for field in operators.DESCRIPTOR.fields:
        if "lns" in field.name:
            setattr(operators, field.name, optional_boolean_pb2.BOOL_FALSE)
    parameters.solution_limit = 1000
    parameters.time_limit.FromMilliseconds(budget_ms)

    assignment = routing.SolveWithParameters(parameters)
    solver_status = routing_enums_pb2.RoutingSearchStatus.Value.Name(routing.status())
    if solver_status == "ROUTING_INVALID":
        raise InvalidSolution("OR-Tools rejected the routing model.")
    if assignment is None:
        return None, solver_status

    routes = {}
    for i, vehicle in enumerate(vehicles):
        if not routing.IsVehicleUsed(assignment, i):
            continue
        index = assignment.Value(routing.NextVar(starts[i]))
        stops = []
        while not routing.IsEnd(index):
            if index not in delivery_index or len(stops) >= len(deliveries):
                raise InvalidSolution("OR-Tools returned an invalid stop sequence.")
            stops.append(delivery_index[index].id)
            index = assignment.Value(routing.NextVar(index))
        if index != ends[i]:
            raise InvalidSolution("OR-Tools returned an invalid destination depot.")
        routes[vehicle.id] = stops
    return routes, solver_status


def _validate_routes(problem: _Problem, paths: dict[str, list[str]]) -> tuple[list[dict], set[str]]:
    assigned: set[str] = set()
    routes = []
    if paths.keys() - {vehicle.id for vehicle in problem.vehicles}:
        raise InvalidSolution("Unknown vehicle in solution.")
    for vehicle in problem.vehicles:
        if vehicle.id not in paths:
            continue
        tail = _Tail(vehicle.start_node, vehicle.starts_at)
        stops = []
        distance = travel = service = 0
        for delivery_id in paths[vehicle.id]:
            if delivery_id not in problem.deliveries or delivery_id in assigned:
                raise InvalidSolution("Unknown or duplicated delivery in solution.")
            delivery = problem.deliveries[delivery_id]
            visit = _visit(problem, vehicle, tail, delivery)
            if visit is None:
                raise InvalidSolution("Route violated a stop constraint.")
            distance += problem.distances[tail.node][delivery.node]
            travel += problem.durations[tail.node][delivery.node]
            service += delivery.service
            tail, arrival, start = visit
            stops.append({
                "delivery_id": delivery_id, "arrival_seconds": arrival,
                "service_start_seconds": start, "departure_seconds": tail.departure,
            })
            assigned.add(delivery_id)
        returned = _return_to_depot(problem, vehicle, tail)
        if not stops or returned is None:
            raise InvalidSolution("Route did not complete a valid depot return.")
        routes.append({
            "vehicle_id": vehicle.id,
            "start_depot_id": vehicle.start_depot_id,
            "end_depot_id": vehicle.end_depot_id,
            "stops": stops,
            "distance_m": distance + problem.distances[tail.node][vehicle.end_node],
            "travel_seconds": travel + problem.durations[tail.node][vehicle.end_node],
            "service_seconds": service,
            "duration_seconds": returned - vehicle.starts_at,
            "load_units": tail.load,
            "capacity_units": vehicle.capacity,
            "geometry": None,
            "fuel_litres": None,
            "fuel_cost_try": None,
        })
    return routes, assigned


def _assignment_reasons(problem: _Problem, ids: list[str]) -> dict[str, str]:
    if not ids:
        return {}

    @cache
    def lower_bounds(depot: int, reverse: bool) -> list[int | float]:
        # Ignore loads, windows and permitted intermediate stops for lower bounds.
        matrix = problem.durations
        cost = [float("inf")] * len(matrix)
        cost[depot] = 0
        frontier = [(0, depot)]
        while frontier:
            elapsed, source = heappop(frontier)
            if elapsed != cost[source]:
                continue
            row = (column[source] for column in matrix) if reverse else matrix[source]
            for target, seconds in enumerate(row):
                if seconds is not None and elapsed + seconds < cost[target]:
                    cost[target] = elapsed + seconds
                    heappush(frontier, (cost[target], target))
        return cost

    def reason(delivery: _Delivery) -> str:
        suitable = [vehicle for vehicle in problem.vehicles if vehicle.capacity >= delivery.demand]
        if not suitable:
            return "capacity_exceeded"
        reachable = []
        for vehicle in suitable:
            outbound = lower_bounds(vehicle.start_node, False)[delivery.node]
            inbound = lower_bounds(vehicle.end_node, True)[delivery.node]
            if outbound + inbound < float("inf"):
                earliest_arrival = vehicle.starts_at + outbound
                start = max(earliest_arrival, delivery.opens) if problem.enforce_windows else earliest_arrival
                reachable.append((vehicle, start, inbound))
        if not reachable:
            return "unreachable"
        allowed = [leg for leg in reachable if not problem.enforce_windows or leg[1] <= delivery.closes]
        if not allowed:
            return "time_window_infeasible"
        if all(start + delivery.service + inbound > vehicle.returns_by for vehicle, start, inbound in allowed):
            return "work_limit_exceeded"
        return "unknown"

    return {delivery_id: reason(problem.deliveries[delivery_id]) for delivery_id in ids}


def solve(
    snapshot: dict,
    distances: Matrix,
    durations: Matrix,
    node_keys: list[NodeKey],
    algorithm: str,
    time_limit_seconds: int,
) -> dict:
    """Solve and replay a planning run without I/O or mutation of the input snapshot."""
    started = perf_counter_ns()
    if algorithm not in ALGORITHMS or type(time_limit_seconds) is not int or not 1 <= time_limit_seconds <= 60:
        raise ValueError("Invalid optimization algorithm or time limit.")
    problem = _problem(snapshot, distances, durations, node_keys, algorithm)
    requested = sorted(problem.deliveries)
    mandatory_solver_status = recovery_solver_status = None
    if algorithm in {"sequential", "nearest"}:
        paths = _baseline(problem, algorithm)
        covered = sum(len(stops) for stops in paths.values())
        solver_status = "HEURISTIC_COMPLETE" if covered == len(requested) else "HEURISTIC_PARTIAL"
        reasons = None
    else:
        reasons = _assignment_reasons(problem, requested)
        # An individually impossible visit cannot participate in any feasible route.
        candidate = replace(problem, deliveries={
            delivery_id: item for delivery_id, item in problem.deliveries.items()
            if reasons[delivery_id] == "unknown"
        })
        budget_ms = time_limit_seconds * 1000
        search_started = perf_counter_ns()
        paths, mandatory_solver_status = _solve_routing(candidate, budget_ms // 3, allow_unassigned=False)
        if paths is None:
            # Give the recovery search the unused budget from the mandatory pass.
            remaining = budget_ms - (perf_counter_ns() - search_started) // 1_000_000
            if remaining > 0:
                paths, recovery_solver_status = _solve_routing(candidate, remaining, allow_unassigned=True)
        solver_status = recovery_solver_status or mandatory_solver_status

    routes, assigned = _validate_routes(problem, paths or {})
    if paths is None:
        status = {
            "ROUTING_INFEASIBLE": "infeasible",
            "ROUTING_FAIL_TIMEOUT": "timeout",
        }.get(solver_status, "no_solution")
    else:
        status = "complete" if len(assigned) == len(requested) else "partial"
    missing = sorted(problem.deliveries.keys() - assigned)
    if reasons is None:
        reasons = _assignment_reasons(problem, missing)
    unassigned = [{"delivery_id": delivery_id, "reason": reasons[delivery_id]} for delivery_id in missing]
    return {
        "requested_ids": requested,
        "assigned_ids": sorted(assigned),
        "unassigned": unassigned,
        "routes": routes,
        "total_distance_m": None if paths is None else sum(route["distance_m"] for route in routes),
        "total_travel_seconds": None if paths is None else sum(route["travel_seconds"] for route in routes),
        "total_service_seconds": None if paths is None else sum(route["service_seconds"] for route in routes),
        "total_duration_seconds": None if paths is None else sum(route["duration_seconds"] for route in routes),
        "runtime_ms": round((perf_counter_ns() - started) / 1_000_000, 3),
        "status": status,
        "solver_status": solver_status,
        "mandatory_solver_status": mandatory_solver_status,
        "recovery_solver_status": recovery_solver_status,
    }
