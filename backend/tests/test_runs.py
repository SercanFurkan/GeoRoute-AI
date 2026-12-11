import os
import time
from pathlib import Path
from threading import Event
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from georoute_api import runs
from georoute_api.main import app
from georoute_api.routing import RoadNetwork, RoutingUnavailable


RUN_REQUEST = {"revision": 0, "algorithm": "sequential", "service_date": "2026-12-14",
               "time_limit_seconds": 1}


def test_runs_require_a_database(monkeypatch):
    monkeypatch.delenv("GEOROUTE_DATABASE_URL", raising=False)
    with TestClient(app) as client:
        response = client.get("/api/v1/runs")
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "database_unavailable"


@pytest.fixture
def runs_workspace(monkeypatch):
    dsn = os.getenv("GEOROUTE_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("GEOROUTE_TEST_DATABASE_URL is not configured")
    schema = f"test_runs_{uuid4().hex}"
    url = make_url(dsn).set(drivername="postgresql+psycopg")
    engine = create_engine(url)
    try:
        with engine.begin() as connection:
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(
                text(f'CREATE TABLE "{schema}".alembic_version (version_num VARCHAR(32) PRIMARY KEY)')
            )
        db_url = url.update_query_dict({"options": f"-c search_path={schema},public"})
        monkeypatch.setenv("GEOROUTE_DATABASE_URL", db_url.render_as_string(hide_password=False))
        command.upgrade(Config(Path(__file__).parents[1] / "alembic.ini"), "0003_runs")
        yield engine, schema
    finally:
        with engine.begin() as connection:
            connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        engine.dispose()


def add_workspace(client):
    assert client.post("/api/v1/depots", json={
        "id": "depot", "name": "Ankara", "longitude": 32.75, "latitude": 39.92,
    }).status_code == 201
    assert client.post("/api/v1/vehicles", json={
        "id": "vehicle", "name": "Araç", "start_depot_id": "depot", "end_depot_id": "depot",
        "capacity_units": 10, "shift_start_seconds": 0, "shift_end_seconds": 7200,
        "max_work_seconds": 7000,
    }).status_code == 201
    return client.post("/api/v1/deliveries", json={
        "id": "delivery", "name": "Çankaya", "longitude": 32.8, "latitude": 39.9,
        "demand_units": 3, "service_seconds": 60, "window_start_seconds": 0, "window_end_seconds": 3600,
    }).json()


def wait_for_run(client, id_):
    until = time.monotonic() + 10
    while time.monotonic() < until:
        run = client.get(f"/api/v1/runs/{id_}").json()
        if run["status"] in {"completed", "failed"}:
            return run
        time.sleep(0.03)
    pytest.fail("Run did not reach a terminal state")


def test_job_lifecycle_idempotency_and_provider_failure(runs_workspace, monkeypatch):
    monkeypatch.delenv("GEOROUTE_ROUTING_URL", raising=False)
    monkeypatch.delenv("GEOROUTE_ROAD_DATA_DATE", raising=False)
    with TestClient(app) as client:
        assert client.post("/api/v1/runs", json=RUN_REQUEST).status_code == 422
        add_workspace(client)
        assert client.post("/api/v1/runs", json=RUN_REQUEST).status_code == 409

        body = {**RUN_REQUEST, "revision": 3}
        key = {"Idempotency-Key": "test-key"}
        queued = client.post("/api/v1/runs", json=body, headers=key)
        assert queued.status_code == 202
        id_ = queued.json()["id"]
        assert queued.headers["location"] == f"/api/v1/runs/{id_}"
        assert queued.json()["status"] == "queued"
        assert client.post("/api/v1/runs", json=body, headers=key).json()["id"] == id_
        assert client.post("/api/v1/runs", json={**body, "algorithm": "nearest"}, headers=key).status_code == 409

        failed = wait_for_run(client, id_)
        assert failed["status"] == "failed"
        assert failed["result"] is None
        assert failed["error"]["code"] == "routing_unavailable"
        assert client.get("/api/v1/runs").json() == [failed]

    with TestClient(app) as restarted:
        assert restarted.get(f"/api/v1/runs/{id_}").json() == failed


def test_restart_marks_abandoned_work_failed(runs_workspace):
    engine, schema = runs_workspace
    client = TestClient(app)  # Submit without starting the worker lifespan.
    add_workspace(client)
    queued = client.post("/api/v1/runs", json={**RUN_REQUEST, "revision": 3}).json()
    with engine.begin() as connection:
        connection.execute(text(
            f'UPDATE "{schema}".planning_runs SET status = \'running\', started_at = now() WHERE id = :id'
        ), {"id": queued["id"]})

    with TestClient(app) as restarted:
        abandoned = wait_for_run(restarted, queued["id"])
    assert abandoned["status"] == "failed"
    assert abandoned["error"]["code"] == "run_interrupted"


class SmallRoadNetwork:
    data_date = "2024-02-16"

    def matrix(self, points):
        assert points == [(32.75, 39.92), (32.8, 39.9)]
        return [[0, 1000], [1200, 0]], [[0, 60], [70, 0]]

    def geometry(self, points):
        assert points == [(32.75, 39.92), (32.8, 39.9), (32.75, 39.92)]
        raise RoutingUnavailable("Test geometry unavailable")


def test_completed_run_comparison_uses_frozen_metrics_and_provenance(runs_workspace, monkeypatch):
    engine, schema = runs_workspace
    monkeypatch.setattr(RoadNetwork, "from_env", lambda: SmallRoadNetwork())
    monkeypatch.setenv("GEOROUTE_ROAD_GRAPH_ID", "sha256:test-graph-v1")
    with TestClient(app) as client:
        delivery = add_workspace(client)
        body = {**RUN_REQUEST, "revision": 3, "fuel_l_per_100_km": 10, "fuel_price_try_per_l": 45}
        invalid = dict(body)
        invalid.pop("fuel_price_try_per_l")
        assert client.post("/api/v1/runs", json=invalid).status_code == 422
        baseline_id = client.post("/api/v1/runs", json=body).json()["id"]
        baseline = wait_for_run(client, baseline_id)
        assert baseline["status"] == "completed"
        result = baseline["result"]
        assert result["total_distance_m"] == 2200
        assert result["total_travel_seconds"] == 130
        assert result["total_duration_seconds"] == 190
        assert result["matrix_summary"]["point_count"] == 2
        assert baseline["data_date"] == "2024-02-16"
        assert result["road_source"]["graph_id"] == "sha256:test-graph-v1"
        assert result["locations"] == {
            "deliveries": [{"id": "delivery", "name": "Çankaya", "longitude": 32.8,
                            "latitude": 39.9, "source": "manual"}],
            "depots": [{"id": "depot", "name": "Ankara", "longitude": 32.75,
                       "latitude": 39.92, "source": "manual"}],
        }
        route = result["routes"][0]
        assert route["geometry"] is None
        assert route["geometry_status"] == "unavailable"
        assert route["fuel_litres"] == 0.22
        assert route["fuel_cost_try"] == 9.90

        delivery.pop("source")
        changed = client.put("/api/v1/deliveries/delivery", json={**delivery, "name": "Yeni ad"})
        assert changed.status_code == 200
        candidate_id = client.post("/api/v1/runs", json={**body, "revision": 4, "algorithm": "nearest"}).json()["id"]
        candidate = wait_for_run(client, candidate_id)
        assert candidate["status"] == "completed"
        assert candidate["result"]["locations"]["deliveries"][0]["name"] == "Yeni ad"
        assert client.get(f"/api/v1/runs/{baseline_id}").json() == baseline
        params = {"baseline_id": baseline_id}
        comparison = client.get(f"/api/v1/runs/{candidate_id}/comparison", params=params).json()
        assert comparison["comparable"]
        assert comparison["distance_delta_m"] == comparison["duration_delta_seconds"] == 0
        assert comparison["added_assigned_ids"] == comparison["removed_assigned_ids"] == []
        assert result["cost_estimate"]["measured"] is False
        assert result["cost_estimate"]["total_fuel_cost_try"] == 9.9
        assert comparison["cost_savings"]["estimated_cost_savings_try"] == 0
        assert comparison["cost_savings_reason"] is None
        geometry = client.get(f"/api/v1/runs/{baseline_id}/geometry").json()
        assert geometry["features"] == [] and geometry["missing_geometry_vehicle_ids"] == ["vehicle"]

        cvrp_id = client.post("/api/v1/runs", json={**body, "revision": 4, "algorithm": "cvrp"}).json()["id"]
        assert wait_for_run(client, cvrp_id)["status"] == "completed"
        comparison = client.get(f"/api/v1/runs/{cvrp_id}/comparison", params=params).json()
        assert not comparison["comparable"]
        assert comparison["reason"] == "constraint_regime_changed"
        assert comparison["distance_delta_m"] is None

    with engine.connect() as connection:
        snapshot, matrix = connection.execute(text(
            f'SELECT snapshot, matrix FROM "{schema}".planning_runs WHERE id = :id'
        ), {"id": baseline_id}).one()
    assert snapshot["deliveries"][0]["name"] == "Çankaya"
    assert matrix["distances"] == [[0, 1000], [1200, 0]]


def test_queued_run_rejects_replaced_graph_with_same_date(runs_workspace, monkeypatch):
    monkeypatch.setattr(RoadNetwork, "from_env", lambda: SmallRoadNetwork())
    monkeypatch.setenv("GEOROUTE_ROAD_GRAPH_ID", "sha256:test-graph-v1")
    client = TestClient(app)  # Submit without running the lifespan worker.
    add_workspace(client)
    queued = client.post("/api/v1/runs", json={**RUN_REQUEST, "revision": 3}).json()

    monkeypatch.setenv("GEOROUTE_ROAD_GRAPH_ID", "sha256:test-graph-v2")
    with TestClient(app) as restarted:
        failed = wait_for_run(restarted, queued["id"])
    assert failed["status"] == "failed"
    assert failed["error"]["code"] == "road_source_changed"
    assert failed["result"] is None


def test_geometry_budget_skips_later_routes_but_keeps_fuel(monkeypatch):
    now = 0.0
    geometry = {"type": "LineString", "coordinates": [[32.75, 39.92], [32.8, 39.9]]}

    class SlowNetwork:
        def geometry(self, points):
            nonlocal now
            now += 13
            return geometry

    monkeypatch.setattr(runs, "monotonic", lambda: now)
    routes = [
        {"start_depot_id": "depot", "end_depot_id": "depot", "distance_m": 2200,
         "stops": [{"delivery_id": "delivery"}]}
        for _ in range(2)
    ]
    points = {("depot", "depot"): (32.75, 39.92), ("delivery", "delivery"): (32.8, 39.9)}
    request = runs.RunRequest(**RUN_REQUEST, fuel_l_per_100_km=10, fuel_price_try_per_l=45)

    runs.enrich_routes(routes, points, SlowNetwork(), request, Event())
    estimate = runs.estimate_fuel(routes, request.fuel_l_per_100_km, request.fuel_price_try_per_l)

    assert estimate["total_fuel_litres"] == 0.44 and estimate["measured"] is False
    assert [route["geometry"] for route in routes] == [geometry, None]
    assert [route["geometry_status"] for route in routes] == ["available", "unavailable"]
    assert [route["fuel_litres"] for route in routes] == [0.22, 0.22]
    assert [route["fuel_cost_try"] for route in routes] == [9.9, 9.9]


class GeometryRoadNetwork(SmallRoadNetwork):
    line = {"type": "LineString", "coordinates": [[32.75, 39.92], [32.8, 39.9], [32.75, 39.92]]}

    def geometry(self, points):
        return self.line


class FailingMatrixNetwork(SmallRoadNetwork):
    def matrix(self, points):
        raise RoutingUnavailable("Test matrix outage")


def test_geometry_retrieval_objective_and_failed_run_isolation(runs_workspace, monkeypatch):
    network = GeometryRoadNetwork()
    monkeypatch.setattr(RoadNetwork, "from_env", lambda: network)
    monkeypatch.setenv("GEOROUTE_ROAD_GRAPH_ID", "sha256:test-graph-v1")
    with TestClient(app) as client:
        add_workspace(client)
        body = {**RUN_REQUEST, "revision": 3, "algorithm": "vrptw", "objective": "duration"}
        assert client.post("/api/v1/runs", json={**body, "objective": "cost"}).status_code == 422
        good_id = client.post("/api/v1/runs", json=body).json()["id"]
        good = wait_for_run(client, good_id)
        assert good["status"] == "completed"
        result = good["result"]
        assert result["algorithm"] == "vrptw" and result["objective"] == "duration"
        assert result["solution_quality"] in {"feasible", "proven_optimal"}
        assert result["validation"]["passed"] and not any(result["validation"]["violations"].values())
        assert result["cost_estimate"] is None

        collection = client.get(f"/api/v1/runs/{good_id}/geometry").json()
        feature, = collection["features"]
        assert feature["geometry"] == GeometryRoadNetwork.line
        assert feature["properties"]["stop_ids"] == ["delivery"]
        assert collection["road_source"]["provider"] == "osrm"

        network.__class__ = FailingMatrixNetwork
        failed_id = client.post("/api/v1/runs", json={**body, "algorithm": "cvrp"}).json()["id"]
        failed = wait_for_run(client, failed_id)
        assert failed["error"]["code"] == "routing_unavailable"
        assert client.get(f"/api/v1/runs/{failed_id}/geometry").status_code == 409
        assert client.get(f"/api/v1/runs/{good_id}").json() == good
        assert client.get(f"/api/v1/runs/{uuid4()}/geometry").status_code == 404


class EchoRoadNetwork:
    """Deterministic road stand-in that records the points the solver asked for."""

    data_date = "2024-02-16"

    def __init__(self):
        self.matrix_points = []

    def matrix(self, points):
        self.matrix_points.append(list(points))
        size = len(points)
        distances = [[0 if i == j else 1000 + 10 * abs(i - j) for j in range(size)] for i in range(size)]
        return distances, [[cell // 10 for cell in row] for row in distances]

    def geometry(self, points):
        raise RoutingUnavailable("Test geometry unavailable")


def add_second_vehicle(client):
    assert client.post("/api/v1/depots", json={
        "id": "depot-b", "name": "Eskişehir", "longitude": 30.52, "latitude": 39.77,
    }).status_code == 201
    assert client.post("/api/v1/vehicles", json={
        "id": "vehicle-b", "name": "Araç B", "start_depot_id": "depot-b", "end_depot_id": "depot-b",
        "capacity_units": 10, "shift_start_seconds": 0, "shift_end_seconds": 7200,
        "max_work_seconds": 7000,
    }).status_code == 201


def test_vehicle_ids_are_validated_sorted_and_part_of_the_idempotency_key(runs_workspace, monkeypatch):
    monkeypatch.delenv("GEOROUTE_ROUTING_URL", raising=False)
    monkeypatch.delenv("GEOROUTE_ROAD_DATA_DATE", raising=False)
    client = TestClient(app)  # Submit without starting the worker lifespan.
    add_workspace(client)
    add_second_vehicle(client)
    body = {**RUN_REQUEST, "revision": 5}

    for invalid in ([], ["vehicle", "vehicle"], ["bad id"], [f"v{i}" for i in range(501)], "vehicle"):
        assert client.post("/api/v1/runs", json={**body, "vehicle_ids": invalid}).status_code == 422

    unknown = client.post("/api/v1/runs", json={**body, "vehicle_ids": ["vehicle", "ghost", "ghost-2"]})
    assert unknown.status_code == 422
    detail = unknown.json()["detail"]
    assert detail["code"] == "unknown_vehicle_ids" and detail["message"]
    assert detail["vehicle_ids"] == ["ghost", "ghost-2"]

    key = {"Idempotency-Key": "vehicle-key"}
    queued = client.post("/api/v1/runs", json={**body, "vehicle_ids": ["vehicle-b", "vehicle"]}, headers=key)
    assert queued.status_code == 202
    assert queued.json()["request"]["vehicle_ids"] == ["vehicle", "vehicle-b"]
    replay = client.post("/api/v1/runs", json={**body, "vehicle_ids": ["vehicle", "vehicle-b"]}, headers=key)
    assert replay.json()["id"] == queued.json()["id"]
    for other in ({**body, "vehicle_ids": ["vehicle"]}, body):
        conflict = client.post("/api/v1/runs", json=other, headers=key)
        assert conflict.status_code == 409 and conflict.json()["detail"]["code"] == "idempotency_conflict"


def test_old_run_records_without_vehicle_ids_still_load(runs_workspace, monkeypatch):
    engine, schema = runs_workspace
    monkeypatch.delenv("GEOROUTE_ROUTING_URL", raising=False)
    monkeypatch.delenv("GEOROUTE_ROAD_DATA_DATE", raising=False)
    client = TestClient(app)
    add_workspace(client)
    queued = client.post("/api/v1/runs", json={**RUN_REQUEST, "revision": 3}).json()
    assert queued["request"]["vehicle_ids"] is None
    with engine.begin() as connection:
        connection.execute(text(
            f'UPDATE "{schema}".planning_runs SET request = request - \'vehicle_ids\' WHERE id = :id'
        ), {"id": queued["id"]})
    loaded = client.get(f"/api/v1/runs/{queued['id']}").json()
    assert loaded["request"]["vehicle_ids"] is None
    assert client.post("/api/v1/runs", json={**RUN_REQUEST, "revision": 3},
                       headers={"Idempotency-Key": "k"}).status_code == 202


def test_solver_sees_only_selected_vehicles_and_comparison_is_scoped(runs_workspace, monkeypatch):
    network = EchoRoadNetwork()
    monkeypatch.setattr(RoadNetwork, "from_env", lambda: network)
    monkeypatch.setenv("GEOROUTE_ROAD_GRAPH_ID", "sha256:test-graph-v1")
    with TestClient(app) as client:
        add_workspace(client)
        add_second_vehicle(client)
        body = {**RUN_REQUEST, "revision": 5}

        all_run = wait_for_run(client, client.post("/api/v1/runs", json=body).json()["id"])
        one_id = client.post("/api/v1/runs", json={**body, "vehicle_ids": ["vehicle"]}).json()["id"]
        one = wait_for_run(client, one_id)
        other = wait_for_run(client, client.post(
            "/api/v1/runs", json={**body, "vehicle_ids": ["vehicle-b"]}).json()["id"])
        same = wait_for_run(client, client.post(
            "/api/v1/runs", json={**body, "vehicle_ids": ["vehicle", "vehicle-b"]}).json()["id"])
        assert all(run["status"] == "completed" for run in (all_run, one, other, same))

        assert all_run["request"]["vehicle_ids"] is None
        assert all_run["result"]["requested_vehicle_ids"] == ["vehicle", "vehicle-b"]
        assert same["result"]["requested_vehicle_ids"] == ["vehicle", "vehicle-b"]
        assert one["result"]["requested_vehicle_ids"] == ["vehicle"]
        assert other["result"]["requested_vehicle_ids"] == ["vehicle-b"]

        # Only the selected vehicle's depot and the delivery reach the road matrix and the result.
        assert network.matrix_points[1] == [(32.75, 39.92), (32.8, 39.9)]
        assert network.matrix_points[2] == [(30.52, 39.77), (32.8, 39.9)]
        assert [route["vehicle_id"] for route in one["result"]["routes"]] == ["vehicle"]
        assert [depot["id"] for depot in one["result"]["locations"]["depots"]] == ["depot"]
        assert [depot["id"] for depot in other["result"]["locations"]["depots"]] == ["depot-b"]
        assert one["result"]["matrix_summary"]["point_count"] == 2
        assert all_run["result"]["matrix_summary"]["point_count"] == 3
        assert one["result"]["constraints_sha256"] != all_run["result"]["constraints_sha256"]
        assert same["result"]["constraints_sha256"] == all_run["result"]["constraints_sha256"]

        def compare(candidate, baseline):
            return client.get(f"/api/v1/runs/{candidate['id']}/comparison",
                              params={"baseline_id": baseline["id"]}).json()

        assert compare(same, all_run)["comparable"]
        assert not compare(one, all_run)["comparable"]
        # A third vehicle on the same depot keeps the matrix identical, so only constraints differ.
        assert client.post("/api/v1/vehicles", json={
            "id": "vehicle-c", "name": "Araç C", "start_depot_id": "depot", "end_depot_id": "depot",
            "capacity_units": 20, "shift_start_seconds": 0, "shift_end_seconds": 7200,
            "max_work_seconds": 7000,
        }).status_code == 201
        third = wait_for_run(client, client.post("/api/v1/runs", json={
            **body, "revision": 6, "vehicle_ids": ["vehicle-c"]}).json()["id"])
        assert third["status"] == "completed"
        assert third["result"]["matrix_summary"]["sha256"] == one["result"]["matrix_summary"]["sha256"]
        scoped = compare(third, one)
        assert not scoped["comparable"] and scoped["reason"] == "constraints_changed"
        assert scoped["distance_delta_m"] is None
