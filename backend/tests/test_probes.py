import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event

from georoute_api import main


def test_health_skips_database(monkeypatch):
    monkeypatch.setenv("GEOROUTE_DATABASE_URL", "postgresql://localhost/example")

    def unexpected_database_check():
        pytest.fail("Liveness attempted to use the database")

    monkeypatch.setattr(main, "check_postgis", unexpected_database_check)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_ready_requires_configuration(monkeypatch):
    monkeypatch.delenv("GEOROUTE_DATABASE_URL", raising=False)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/ready")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


@pytest.mark.parametrize(
    "database_url",
    [
        " ",
        "postgresql://probe:private-token@localhost:invalid/example",
        "postgresql://localhost/example?port=nonnumeric",
        "postgresql://localhost/example?host=2001:db8::1234&host=2001:db8::5678",
        "sqlite:///private-token.db",
    ],
)
def test_ready_handles_invalid_configuration(monkeypatch, database_url):
    monkeypatch.setenv("GEOROUTE_DATABASE_URL", database_url)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/ready")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


def test_ready_handles_unreachable_postgresql(monkeypatch, tmp_path):
    monkeypatch.setenv(
        "GEOROUTE_DATABASE_URL",
        f"postgresql://probe:private-token@/example?host={tmp_path}",
    )
    with TestClient(main.app) as client:
        response = client.get("/api/v1/ready")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}


@pytest.mark.parametrize(
    ("postgis_result", "status_code", "response_body"),
    [
        ("3.5 USE_GEOS=1 USE_PROJ=1", 200, {"status": "ready"}),
        ("", 503, {"status": "unavailable"}),
        (None, 503, {"status": "unavailable"}),
    ],
)
def test_ready_checks_postgis_query(monkeypatch, postgis_result, status_code, response_body):
    monkeypatch.setenv("GEOROUTE_DATABASE_URL", "postgresql+psycopg://localhost/example")
    engine = create_engine("sqlite://")
    if postgis_result is not None:
        @event.listens_for(engine, "connect")
        def install_postgis_function(connection, _record):
            connection.create_function("PostGIS_Version", 0, lambda: postgis_result)

    monkeypatch.setattr(main, "create_database_engine", lambda _url: engine)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/ready")

    assert response.status_code == status_code
    assert response.json() == response_body


def test_ready_with_postgresql_and_postgis(monkeypatch):
    database_url = os.getenv("GEOROUTE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("GEOROUTE_TEST_DATABASE_URL is not configured")

    monkeypatch.setenv("GEOROUTE_DATABASE_URL", database_url)
    with TestClient(main.app) as client:
        response = client.get("/api/v1/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ready"}
