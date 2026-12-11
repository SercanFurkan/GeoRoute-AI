import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from georoute_api.main import app


DELIVERY = {
    "id": "delivery-a", "name": "Çankaya", "longitude": 32.8, "latitude": 39.9,
    "demand_units": 3, "service_seconds": 60,
    "window_start_seconds": 0, "window_end_seconds": 3600,
}
DEPOT = {"id": "depot-a", "name": "Ankara", "longitude": 32.75, "latitude": 39.92}
VEHICLE = {
    "id": "vehicle-a", "name": "Araç A", "start_depot_id": "depot-a", "end_depot_id": "depot-a",
    "capacity_units": 10, "shift_start_seconds": 0, "shift_end_seconds": 7200,
    "max_work_seconds": 5400,
}


@pytest.fixture
def workspace(monkeypatch):
    dsn = os.getenv("GEOROUTE_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("GEOROUTE_TEST_DATABASE_URL is not configured")
    schema = f"test_planning_{uuid4().hex}"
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
        command.upgrade(Config(Path(__file__).parents[1] / "alembic.ini"), "0002_planning")
        with TestClient(app, base_url="http://testserver/api/v1") as client:
            yield client, engine, schema
    finally:
        with engine.begin() as connection:
            connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        engine.dispose()


def test_workspace_returns_sanitized_503_without_database(monkeypatch):
    monkeypatch.delenv("GEOROUTE_DATABASE_URL", raising=False)
    with TestClient(app) as client:
        response = client.get("/api/v1/workspace")
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "database_unavailable"


def test_delivery_round_trip_uses_postgis_and_revision(workspace):
    client, engine, schema = workspace
    before = client.get("workspace").json()["revision"]
    created = client.post("deliveries", json=DELIVERY, headers={"X-Workspace-Revision": str(before)})
    assert created.status_code == 201
    assert created.json() == {**DELIVERY, "source": "manual"}

    with engine.connect() as connection:
        x, y, srid = connection.execute(text(
            f'SELECT ST_X(location), ST_Y(location), ST_SRID(location) FROM "{schema}".deliveries'
        )).one()
    assert (x, y, srid) == (32.8, 39.9, 4326)

    stale = client.put(
        "deliveries/delivery-a", json=DELIVERY, headers={"X-Workspace-Revision": str(before)}
    )
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "revision_conflict"
    updated = client.put("deliveries/delivery-a", json={**DELIVERY, "latitude": 40.0})
    assert updated.status_code == 200
    assert updated.json()["latitude"] == 40.0
    assert client.get("deliveries").json() == [updated.json()]
    assert client.delete("deliveries/delivery-a").status_code == 204
    assert client.get("workspace").json()["deliveries"] == []
    reused = client.post("deliveries", json=DELIVERY)
    assert reused.status_code == 409
    assert reused.json()["detail"]["code"] == "duplicate_id"


def test_invalid_delivery_fields_and_vehicle_depot_links(workspace):
    client, _, _ = workspace
    assert client.post("deliveries", json={**DELIVERY, "latitude": 91.0}).status_code == 422
    assert client.post("deliveries", json={**DELIVERY, "demand_units": True}).status_code == 422
    assert client.post("deliveries", json={**DELIVERY, "window_start_seconds": 4000}).status_code == 422
    bad_vehicle = client.post("vehicles", json=VEHICLE)
    assert bad_vehicle.status_code == 422
    assert bad_vehicle.json()["detail"]["code"] == "invalid_depot"
    assert client.post("depots", json=DEPOT).status_code == 201
    assert client.post("vehicles", json={**VEHICLE, "max_work_seconds": 8000}).status_code == 422
    assert client.post("vehicles", json=VEHICLE).status_code == 201
    conflict = client.delete("depots/depot-a")
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["code"] == "depot_in_use"
    assert client.delete("vehicles/vehicle-a").status_code == 204
    assert client.delete("depots/depot-a").status_code == 204


def test_nonfinite_coordinate_returns_field_validation(workspace):
    client, _, _ = workspace
    response = client.post(
        "depots",
        content=json.dumps({**DEPOT, "longitude": float("nan")}),
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "longitude"]


def test_parallel_writes_with_same_revision_admit_one(workspace):
    client, _, _ = workspace
    revision = client.get("workspace").json()["revision"]

    def create(id_):
        return client.post(
            "deliveries", json={**DELIVERY, "id": id_},
            headers={"X-Workspace-Revision": str(revision)},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert sorted(executor.map(create, ["delivery-a", "delivery-b"])) == [201, 409]
    updated = client.get("workspace").json()
    assert updated["revision"] == revision + 1
    assert len(updated["deliveries"]) == 1


def test_csv_previews_rows_and_commits_only_valid_rows(workspace):
    client, _, _ = workspace
    payload = {
        "format": "csv",
        "content": ",".join(DELIVERY) + "\n"
                   "new-a,Çankaya,32.8,39.9,3,60,0,3600\n"
                   "new-a,Yenimahalle,32.7,39.9,3,60,0,3600\n"
                   "bad-a,Etimesgut,32.7,99,3,60,0,3600\n",
    }
    preview = client.post("imports/preview", json=payload)
    assert preview.status_code == 200
    assert preview.json()["valid_count"] == 1
    assert preview.json()["imported_count"] == 0
    assert [row["status"] for row in preview.json()["rows"]] == ["valid", "duplicate", "invalid"]
    assert client.get("deliveries").json() == []
    commit = client.post("imports/commit", json=payload)
    assert commit.status_code == 200
    assert commit.json()["imported_count"] == 1
    workspace_snapshot = client.get("workspace").json()
    assert [delivery["source"] for delivery in workspace_snapshot["deliveries"]] == ["import"]
    assert client.post("imports/commit", json=payload).json()["imported_count"] == 0
    assert client.get("workspace").json() == workspace_snapshot


def test_over_limit_and_malformed_imports_never_write(workspace):
    client, _, _ = workspace
    initial = client.get("workspace").json()
    content = ",".join(DELIVERY) + "\n" + "".join(
        f"delivery-{index},Çankaya,32.8,39.9,3,60,0,3600\n" for index in range(501)
    )
    too_many = client.post("imports/commit", json={"format": "csv", "content": content})
    assert too_many.status_code == 422
    assert too_many.json()["detail"]["code"] == "import_row_limit"

    malformed = client.post("imports/commit", json={"format": "geojson", "content": "{oops"})
    assert malformed.status_code == 422
    assert malformed.json()["detail"]["code"] == "invalid_import"
    assert client.get("workspace").json() == initial


def test_geojson_preserves_coordinate_order_and_demo_provenance(workspace):
    client, _, _ = workspace
    properties = {k: v for k, v in DELIVERY.items() if k not in {"longitude", "latitude"}}
    payload = {"format": "geojson", "content": json.dumps({
        "type": "FeatureCollection",
        "features": [{"type": "Feature", "geometry": {
            "type": "Point", "coordinates": [32.8, 39.9],
        }, "properties": properties}],
    })}
    assert client.post("imports/commit", json=payload).json()["imported_count"] == 1
    imported = client.get("deliveries").json()[0]
    assert (imported["longitude"], imported["latitude"]) == (32.8, 39.9)

    demo = client.post("demo")
    assert demo.status_code == 200
    data = demo.json()
    assert len(data["deliveries"]) == 101
    assert len(data["vehicles"]) == 5
    assert len(data["depots"]) == 1
    assert client.post("demo").json() == data
    example = next(delivery for delivery in data["deliveries"] if delivery["source"] == "synthetic")
    result = client.put(
        f"deliveries/{example['id']}",
        json={**{key: example[key] for key in DELIVERY}, "name": "Düzeltilen örnek"},
    )
    assert result.status_code == 200
    assert result.json()["source"] == "synthetic"
