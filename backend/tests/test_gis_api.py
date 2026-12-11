from fastapi.testclient import TestClient

from georoute_api.main import app


def test_invalid_coordinate_never_reaches_provider() -> None:
    with TestClient(app) as client:
        response = client.post("/api/v1/routing/snap", json={"longitude": 181, "latitude": 39.9})
    assert response.status_code == 422


def test_routing_without_a_configured_provider_is_explicit(monkeypatch) -> None:
    monkeypatch.delenv("GEOROUTE_ROUTING_URL", raising=False)
    monkeypatch.delenv("GEOROUTE_ROAD_DATA_DATE", raising=False)
    with TestClient(app) as client:
        response = client.post("/api/v1/routing/matrix", json={"points": [[32.8, 39.9]]})
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "routing_unavailable"


def test_cross_origin_browser_write_is_rejected_before_request_processing() -> None:
    with TestClient(app) as client:
        response = client.post("/api/v1/demo", headers={"Origin": "https://unrelated.example"})
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "untrusted_origin"
