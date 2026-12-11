"""Persistent local run queue, road-backed results, and scoped comparison."""

import asyncio
import hashlib
import json
import os
import re
from contextlib import asynccontextmanager
from datetime import date, datetime
from threading import Event, Thread
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Header, HTTPException, Response
from ortools import __version__ as ortools_version
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator
from sqlalchemy import bindparam, create_engine, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.engine import Connection, Engine, URL
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import NullPool

from georoute_api.costs import compare_estimates, estimate_fuel
# Import the solver on the main thread at module load: its guarded SWIG import uses
# the process-global warnings state (see optimization.py) and must not race the worker.
from georoute_api.optimization import InvalidSolution, SolverFailure, solve
from georoute_api.planning import DbConnection, ResourceId, problem, revision_for_write, workspace_snapshot
from georoute_api.routing import MAX_MATRIX_POINTS, RoadNetwork, RoutingUnavailable
from georoute_api.settings import Settings


Algorithm = Literal["sequential", "nearest", "cvrp", "vrptw"]
Objective = Literal["distance", "duration"]
RunStatus = Literal["queued", "running", "completed", "failed"]
Revision = Annotated[int, Field(strict=True, ge=0, le=2**63 - 1)]
TimeLimit = Annotated[int, Field(strict=True, ge=1, le=60)]
Fuel = Annotated[float, Field(strict=True, ge=0, le=1_000_000, allow_inf_nan=False)]
IdempotencyKey = Annotated[
    str, StringConstraints(pattern=r"^[!-~]{1,128}$")
]
NodeKey = tuple[Literal["depot", "delivery"], str]
Point = tuple[float, float]

PUBLIC_COLUMNS = "id, status, created_at, revision, request, data_date, result, error"
RUN_HISTORY_LIMIT = 50
ACTIVE_RUN_LIMIT = 8
QUEUE_LOCK_KEY = 4737694
POLL_SECONDS = 0.3
GEOMETRY_BUDGET_SECONDS = 12


class RunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: Revision
    algorithm: Algorithm
    service_date: date
    time_limit_seconds: TimeLimit
    objective: Objective = "distance"
    fuel_l_per_100_km: Fuel | None = None
    fuel_price_try_per_l: Fuel | None = None
    vehicle_ids: Annotated[list[ResourceId], Field(min_length=1, max_length=500)] | None = None

    @field_validator("vehicle_ids")
    @classmethod
    def unique_sorted_vehicle_ids(cls, value):
        if value is None:
            return value
        if len(set(value)) != len(value):
            raise ValueError("Araç kimlikleri benzersiz olmalı.")
        return sorted(value)

    @field_validator("service_date", mode="before")
    @classmethod
    def valid_service_date(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("Hizmet günü YYYY-MM-DD biçiminde olmalı.")
        return value

    @model_validator(mode="after")
    def validate_fuel_pair(self):
        if (self.fuel_l_per_100_km is None) != (self.fuel_price_try_per_l is None):
            raise ValueError("Yakıt tüketimi ve fiyatı birlikte girilmeli.")
        return self


class RunError(BaseModel):
    code: str
    message: str


class RunRecord(BaseModel):
    id: UUID
    status: RunStatus
    created_at: datetime
    revision: int
    request: RunRequest
    data_date: date | None
    result: dict | None
    error: RunError | None


class RunComparison(BaseModel):
    comparable: bool
    reason: str | None
    baseline: RunRecord
    candidate: RunRecord
    distance_delta_m: int | None
    distance_delta_percent: float | None
    duration_delta_seconds: int | None
    duration_delta_percent: float | None
    added_assigned_ids: list[str]
    removed_assigned_ids: list[str]
    cost_savings: dict | None = None
    cost_savings_reason: str | None = None


class RouteGeometryCollection(BaseModel):
    type: Literal["FeatureCollection"]
    features: list[dict]
    run_id: UUID
    road_source: dict | None
    missing_geometry_vehicle_ids: list[str]


router = APIRouter(prefix="/api/v1", tags=["runs"])


def road_nodes(snapshot: dict) -> tuple[list[NodeKey], list[Point]]:
    used_depots = {
        vehicle[field]
        for vehicle in snapshot["vehicles"]
        for field in ("start_depot_id", "end_depot_id")
    }
    locations = [
        (("depot", depot["id"]), depot) for depot in snapshot["depots"] if depot["id"] in used_depots
    ]
    locations.extend((("delivery", delivery["id"]), delivery) for delivery in snapshot["deliveries"])
    return (
        [key for key, _ in locations],
        [(record["longitude"], record["latitude"]) for _, record in locations],
    )


def scoped_snapshot(snapshot: dict, vehicle_ids: list[str] | None) -> dict:
    """Return the snapshot the solver may see: selected vehicles and the depots they use."""
    if vehicle_ids is None:
        return snapshot
    selected = set(vehicle_ids)
    vehicles = [vehicle for vehicle in snapshot["vehicles"] if vehicle["id"] in selected]
    used_depots = {vehicle[field] for vehicle in vehicles for field in ("start_depot_id", "end_depot_id")}
    return {
        **snapshot, "vehicles": vehicles,
        "depots": [depot for depot in snapshot["depots"] if depot["id"] in used_depots],
    }


def road_graph_id() -> str | None:
    value = os.getenv("GEOROUTE_ROAD_GRAPH_ID", "").strip()
    if value and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}", value):
        raise RoutingUnavailable("Invalid road graph identifier.")
    return value or None


@router.post("/runs", response_model=RunRecord, status_code=202)
def submit_run(
    request: RunRequest,
    response: Response,
    connection: DbConnection,
    idempotency_key: Annotated[IdempotencyKey | None, Header(alias="Idempotency-Key")] = None,
) -> dict:
    # The workspace row serializes revision validation, replay lookup, and queue admission.
    revision = revision_for_write(connection, None)
    request_data = request.model_dump(mode="json")
    if idempotency_key is not None:
        replay = connection.execute(text(
            f"SELECT {PUBLIC_COLUMNS} FROM planning_runs WHERE idempotency_key = :key"
        ), {"key": idempotency_key}).mappings().one_or_none()
        if replay is not None:
            if RunRequest.model_validate(replay["request"]).model_dump(mode="json") != request_data:
                raise problem(409, "idempotency_conflict", "İş anahtarı farklı bir çalışma için kullanıldı.")
            response.headers["Location"] = f"/api/v1/runs/{replay['id']}"
            return dict(replay)

    if request.revision != revision:
        raise problem(409, "revision_conflict", "Plan değişti. Güncel verileri açın.")
    snapshot = workspace_snapshot(connection)
    if not snapshot["deliveries"] or not snapshot["vehicles"] or not snapshot["depots"]:
        raise problem(422, "empty_scope", "Çalışma için teslimat, araç ve depo gerekli.")
    if request.vehicle_ids is not None:
        known = {vehicle["id"] for vehicle in snapshot["vehicles"]}
        unknown = [id_ for id_ in request.vehicle_ids if id_ not in known]
        if unknown:
            raise HTTPException(422, detail={
                "code": "unknown_vehicle_ids",
                "message": "Seçilen araçlardan bazıları planda bulunamadı.",
                "vehicle_ids": unknown,
            })
    keys, _ = road_nodes(scoped_snapshot(snapshot, request.vehicle_ids))
    if len(keys) > MAX_MATRIX_POINTS:
        raise problem(422, "scope_limit", f"Çalışma en fazla {MAX_MATRIX_POINTS} yol konumu içerebilir.")
    active_count = connection.execute(text(
        "SELECT count(*) FROM planning_runs WHERE status IN ('queued', 'running')"
    )).scalar_one()
    if active_count >= ACTIVE_RUN_LIMIT:
        raise problem(503, "run_queue_full", "Çalışma kuyruğu dolu. Daha sonra yeniden deneyin.")

    try:
        network = RoadNetwork.from_env()
        snapshot["_georoute_graph_id"] = road_graph_id()
    except RoutingUnavailable:
        network = None

    id_ = uuid4()
    row = connection.execute(text(
        "INSERT INTO planning_runs (id, status, revision, idempotency_key, request, snapshot, data_date) "
        "VALUES (:id, 'queued', :revision, :key, :request, :snapshot, :data_date) "
        f"RETURNING {PUBLIC_COLUMNS}"
    ).bindparams(bindparam("request", type_=JSONB), bindparam("snapshot", type_=JSONB)), {
        "id": id_, "revision": revision, "key": idempotency_key,
        "request": request_data, "snapshot": snapshot,
        "data_date": date.fromisoformat(network.data_date) if network else None,
    }).mappings().one()
    response.headers["Location"] = f"/api/v1/runs/{id_}"
    return dict(row)


@router.get("/runs", response_model=list[RunRecord])
def list_runs(connection: DbConnection) -> list[dict]:
    return [dict(row) for row in connection.execute(text(
        f"SELECT {PUBLIC_COLUMNS} FROM planning_runs ORDER BY created_at DESC, id DESC LIMIT :limit"
    ), {"limit": RUN_HISTORY_LIMIT}).mappings()]


def run_record(connection: Connection, id_: UUID) -> dict:
    row = connection.execute(text(
        f"SELECT {PUBLIC_COLUMNS} FROM planning_runs WHERE id = :id"
    ), {"id": id_}).mappings().one_or_none()
    if row is None:
        raise problem(404, "run_not_found", "Çalışma bulunamadı.")
    return dict(row)


@router.get("/runs/{id}", response_model=RunRecord)
def get_run(id: UUID, connection: DbConnection) -> dict:
    return run_record(connection, id)


def comparison_reason(baseline: dict, candidate: dict) -> str | None:
    if baseline["status"] != "completed" or candidate["status"] != "completed":
        return "run_not_completed"
    previous, current = baseline["result"], candidate["result"]
    if set(previous["requested_ids"]) != set(current["requested_ids"]):
        return "requested_scope_changed"
    if set(previous["assigned_ids"]) != set(current["assigned_ids"]):
        return "assigned_scope_changed"
    if baseline["request"]["service_date"] != candidate["request"]["service_date"]:
        return "service_date_changed"
    if previous.get("constraint_regime") != current.get("constraint_regime"):
        return "constraint_regime_changed"
    if previous.get("road_source") != current.get("road_source"):
        return "road_source_changed"
    baseline_matrix, candidate_matrix = previous.get("matrix_summary", {}), current.get("matrix_summary", {})
    if not baseline_matrix.get("sha256") or baseline_matrix["sha256"] != candidate_matrix.get("sha256"):
        return "matrix_changed"
    if not previous.get("constraints_sha256") or previous["constraints_sha256"] != current.get("constraints_sha256"):
        return "constraints_changed"
    metrics = ("total_distance_m", "total_duration_seconds")
    if any(previous.get(metric) is None or current.get(metric) is None for metric in metrics):
        return "metrics_unavailable"
    return None


def compare_runs(baseline: dict, candidate: dict) -> dict:
    reason = comparison_reason(baseline, candidate)
    assigned_before = set((baseline["result"] or {}).get("assigned_ids", []))
    assigned_after = set((candidate["result"] or {}).get("assigned_ids", []))
    distance_delta = duration_delta = distance_percent = duration_percent = None
    savings, savings_reason = None, reason
    if reason is None:
        savings, savings_reason = compare_estimates(
            baseline["result"].get("cost_estimate"), candidate["result"].get("cost_estimate"),
        )
        previous, current = baseline["result"], candidate["result"]
        distance_delta = current["total_distance_m"] - previous["total_distance_m"]
        duration_delta = current["total_duration_seconds"] - previous["total_duration_seconds"]
        if previous["total_distance_m"]:
            distance_percent = 100 * distance_delta / previous["total_distance_m"]
        if previous["total_duration_seconds"]:
            duration_percent = 100 * duration_delta / previous["total_duration_seconds"]
    return {
        "comparable": reason is None, "reason": reason,
        "baseline": baseline, "candidate": candidate,
        "distance_delta_m": distance_delta, "distance_delta_percent": distance_percent,
        "duration_delta_seconds": duration_delta, "duration_delta_percent": duration_percent,
        "added_assigned_ids": sorted(assigned_after - assigned_before),
        "removed_assigned_ids": sorted(assigned_before - assigned_after),
        "cost_savings": savings, "cost_savings_reason": savings_reason,
    }


@router.get("/runs/{id}/comparison", response_model=RunComparison)
def comparison(id: UUID, baseline_id: UUID, connection: DbConnection) -> dict:
    return compare_runs(run_record(connection, baseline_id), run_record(connection, id))


@router.get("/runs/{id}/geometry", response_model=RouteGeometryCollection)
def route_geometry(id: UUID, connection: DbConnection) -> dict:
    record = run_record(connection, id)
    if record["status"] != "completed":
        raise problem(409, "run_not_completed", "Çalışma tamamlanmadan rota geometrisi alınamaz.")
    result = record["result"]
    features, missing = [], []
    for route in result["routes"]:
        if route.get("geometry") is None:
            missing.append(route["vehicle_id"])
            continue
        features.append({
            "type": "Feature",
            "id": route["vehicle_id"],
            "geometry": route["geometry"],
            "properties": {
                "vehicle_id": route["vehicle_id"],
                "stop_ids": [stop["delivery_id"] for stop in route["stops"]],
                "distance_m": route["distance_m"],
                "travel_seconds": route["travel_seconds"],
                "geometry_source": "road_network",
            },
        })
    return {
        "type": "FeatureCollection", "features": features, "run_id": record["id"],
        "road_source": result.get("road_source"), "missing_geometry_vehicle_ids": missing,
    }


def fingerprint(value: object) -> str:
    encoded = json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()
    return hashlib.sha256(encoded).hexdigest()


def constraints_fingerprint(snapshot: dict, algorithm: Algorithm) -> str:
    delivery_fields = ["id", "demand_units", "service_seconds"]
    if algorithm != "cvrp":
        delivery_fields.extend(("window_start_seconds", "window_end_seconds"))
    vehicle_fields = (
        "id", "start_depot_id", "end_depot_id", "capacity_units",
        "shift_start_seconds", "shift_end_seconds", "max_work_seconds",
    )
    return fingerprint({
        "deliveries": [{key: row[key] for key in delivery_fields} for row in snapshot["deliveries"]],
        "vehicles": [{key: row[key] for key in vehicle_fields} for row in snapshot["vehicles"]],
    })


class RunFailure(Exception):
    def __init__(self, code: str, message: str):
        self.error = {"code": code, "message": message}


INTERRUPTED = {"code": "run_interrupted", "message": "Çalışma servis kapanırken kesildi."}


def ensure_active(stop: Event) -> None:
    if stop.is_set():
        raise RunFailure(**INTERRUPTED)


def enrich_routes(
    routes: list[dict],
    node_locations: dict[NodeKey, Point],
    network: RoadNetwork,
    request: RunRequest,
    stop: Event,
) -> None:
    # Stop starting requests after the shared budget. One in-flight call may
    # finish after the deadline and keeps the routing adapter's own timeout.
    deadline = monotonic() + GEOMETRY_BUDGET_SECONDS
    for route in routes:
        ensure_active(stop)
        geometry = None
        if monotonic() < deadline:
            points = [node_locations[("depot", route["start_depot_id"])]]
            points.extend(node_locations[("delivery", row["delivery_id"])] for row in route["stops"])
            points.append(node_locations[("depot", route["end_depot_id"])])
            try:
                geometry = network.geometry(points)
            except RoutingUnavailable:
                pass
        route["geometry"] = geometry
        route["geometry_status"] = "available" if geometry is not None else "unavailable"


def calculate_run(work: dict, stop: Event) -> tuple[dict, dict]:
    ensure_active(stop)
    network = RoadNetwork.from_env()
    if network is None or work["data_date"] is None:
        raise RunFailure("routing_unavailable", "Yol ağı sağlayıcısı kullanılamıyor.")
    graph_id = road_graph_id()
    if network.data_date != work["data_date"].isoformat() or graph_id != work["snapshot"].get("_georoute_graph_id"):
        raise RunFailure("road_source_changed", "Yol ağı değişti. Yeni bir çalışma başlatın.")
    request = RunRequest.model_validate(work["request"])
    snapshot = scoped_snapshot(work["snapshot"], request.vehicle_ids)
    keys, points = road_nodes(snapshot)
    distances, durations = network.matrix(points)
    ensure_active(stop)

    try:
        result = solve(
            snapshot, distances, durations, keys, request.algorithm, request.time_limit_seconds,
            request.objective,
        )
    except SolverFailure as error:
        raise RunFailure("solver_failed", "Çözücü geçerli bir model veya rota döndürmedi.") from error
    except InvalidSolution as error:
        raise RunFailure("solution_invalid", "Çözüm bağımsız kısıt denetiminden geçmedi.") from error
    ensure_active(stop)
    enrich_routes(result["routes"], dict(zip(keys, points, strict=True)), network, request, stop)
    # No plan means no estimate: never report a 0 TRY cost for a run without routes.
    result["cost_estimate"] = None if result["total_distance_m"] is None else estimate_fuel(
        result["routes"], request.fuel_l_per_100_km, request.fuel_price_try_per_l,
    )
    result["algorithm"] = request.algorithm
    result["requested_vehicle_ids"] = sorted(vehicle["id"] for vehicle in snapshot["vehicles"])
    ensure_active(stop)

    source = {
        "provider": "osrm", "profile": "driving", "data_date": network.data_date, "traffic": "none",
        "distance_unit": "m", "duration_unit": "s", "timezone": "Europe/Istanbul", "graph_id": graph_id,
    }
    matrix = {
        "node_keys": keys, "points": points, "distances": distances, "durations": durations,
        "road_source": source,
    }
    result["matrix_summary"] = {
        "sha256": fingerprint(matrix), "point_count": len(keys),
        "unreachable_cells": sum(cell is None for row in distances for cell in row),
    }
    result["road_source"] = source
    result["locations"] = historical_locations(snapshot, keys)
    result["solver_version"] = ortools_version if request.algorithm in {"cvrp", "vrptw"} else None
    result["constraint_regime"] = "capacity" if request.algorithm == "cvrp" else "time_windows"
    result["constraints_sha256"] = constraints_fingerprint(snapshot, request.algorithm)
    return result, matrix


def historical_locations(snapshot: dict, keys: list[NodeKey]) -> dict:
    fields = ("id", "name", "longitude", "latitude", "source")
    used_depots = {id_ for kind, id_ in keys if kind == "depot"}
    return {
        "deliveries": [{field: row[field] for field in fields} for row in snapshot["deliveries"]],
        "depots": [{field: row[field] for field in fields} for row in snapshot["depots"] if row["id"] in used_depots],
    }


def store_failure(connection: Connection, id_: UUID, error: dict) -> None:
    with connection.begin():
        connection.execute(text(
            "UPDATE planning_runs SET status = 'failed', error = :error "
            "WHERE id = :id AND status = 'running'"
        ).bindparams(bindparam("error", type_=JSONB)), {"id": id_, "error": error})


def process_work(connection: Connection, work: dict, stop: Event) -> None:
    try:
        result, matrix = calculate_run(work, stop)
    except RunFailure as failure:
        store_failure(connection, work["id"], failure.error)
    except RoutingUnavailable:
        store_failure(connection, work["id"], {
            "code": "routing_unavailable", "message": "Yol ağı sağlayıcısı kullanılamıyor.",
        })
    except Exception:
        store_failure(connection, work["id"], {
            "code": "run_failed", "message": "Çalışma tamamlanamadı.",
        })
    else:
        with connection.begin():
            connection.execute(text(
                "UPDATE planning_runs SET status = 'completed', result = :result, matrix = :matrix "
                "WHERE id = :id AND status = 'running'"
            ).bindparams(bindparam("result", type_=JSONB), bindparam("matrix", type_=JSONB)), {
                "id": work["id"], "result": result, "matrix": matrix,
            })


def process_one(engine: Engine, stop: Event) -> bool:
    # Use a session lock to own the single local worker without holding a database
    # transaction across provider and solver calls. Disconnect releases ownership.
    with engine.connect() as connection:
        with connection.begin():
            owns_queue = connection.execute(text(
                "SELECT pg_try_advisory_lock(:key, hashtext(current_schema()::text))"
            ), {"key": QUEUE_LOCK_KEY}).scalar_one()
            if not owns_queue:
                return False
            # A prior owner may have stopped after claiming a job. Terminal state
            # stays available under its original ID, and queued jobs are resumed.
            connection.execute(text(
                "UPDATE planning_runs SET status = 'failed', error = :error WHERE status = 'running'"
            ).bindparams(bindparam("error", type_=JSONB)), {"error": INTERRUPTED})
            work = connection.execute(text(
                "UPDATE planning_runs SET status = 'running', started_at = clock_timestamp() "
                "WHERE id = (SELECT id FROM planning_runs WHERE status = 'queued' "
                "ORDER BY created_at, id LIMIT 1 FOR UPDATE) "
                "RETURNING id, request, snapshot, data_date"
            )).mappings().one_or_none()
        if work is None:
            return False
        process_work(connection, dict(work), stop)
        return True


def run_worker(url: URL, stop: Event) -> None:
    try:
        engine = create_engine(url, poolclass=NullPool, connect_args={"connect_timeout": 3})
    except (SQLAlchemyError, ValueError):
        return
    try:
        while not stop.is_set():
            try:
                if process_one(engine, stop):
                    continue
            except SQLAlchemyError:
                # A database restart or an incomplete startup migration can be transient.
                pass
            stop.wait(POLL_SECONDS)
    finally:
        engine.dispose()


@asynccontextmanager
async def lifespan(_app):
    stop = Event()
    url = Settings().postgresql_url()
    if url is None:
        yield
        return

    worker = Thread(target=run_worker, args=(url, stop), name="georoute-run-worker", daemon=True)
    worker.start()
    try:
        yield
    finally:
        stop.set()
        await asyncio.to_thread(worker.join, 1)
