"""Assistant contract tests. Run records are synthetic fixtures; the offline mock
provider makes no network call."""

import socket
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient

from georoute_api import assistant
from georoute_api.assistant import Conversation, ProviderTurn, ToolCall
from georoute_api.main import app
from georoute_api.planning import get_connection, problem

RUN_ID = UUID("58ab7746-8632-4c7c-920b-2ae56992aa71")


def completed_run(revision: int = 7) -> dict:
    return {
        "id": RUN_ID, "status": "completed", "revision": revision,
        "request": {"algorithm": "vrptw", "service_date": "2026-12-14"},
        "result": {
            "requested_ids": ["ANK-D-001", "ANK-D-002", "ANK-D-003"],
            "assigned_ids": ["ANK-D-001", "ANK-D-002"],
            "unassigned": [{"delivery_id": "ANK-D-003", "reason": "time_window_infeasible"}],
            "routes": [{
                "vehicle_id": "ANK-V-01", "distance_m": 42_350, "duration_seconds": 22_320,
                "load_units": 10, "capacity_units": 120, "geometry": {"type": "LineString", "coordinates": []},
                "stops": [
                    {"delivery_id": "ANK-D-001", "arrival_seconds": 31_260, "service_start_seconds": 32_400,
                     "departure_seconds": 32_760},
                    {"delivery_id": "ANK-D-002", "arrival_seconds": 33_600, "service_start_seconds": 33_600,
                     "departure_seconds": 34_080},
                ],
            }],
            "total_distance_m": 42_350, "total_duration_seconds": 22_320, "solver_status": "ROUTING_SUCCESS",
            "road_source": {"data_date": "2024-02-16", "traffic": "none"},
        },
    }


class FakeResult:
    def __init__(self, value):
        self.value = value

    def scalar_one(self):
        return self.value


class FakeConnection:
    def __init__(self, revision: int):
        self.revision = revision

    def execute(self, *_args, **_kwargs):
        return FakeResult(self.revision)


@pytest.fixture
def client(monkeypatch):
    state = {"run": completed_run(), "revision": 7}

    def fake_run_record(_connection, id_):
        if id_ != state["run"]["id"]:
            raise problem(404, "run_not_found", "Çalışma bulunamadı.")
        return state["run"]

    monkeypatch.setattr(assistant, "run_record", fake_run_record)
    monkeypatch.delenv("GEOROUTE_ASSISTANT_PROVIDER", raising=False)
    app.dependency_overrides[get_connection] = lambda: FakeConnection(state["revision"])
    try:
        with TestClient(app) as test_client:
            yield test_client, state
    finally:
        app.dependency_overrides.pop(get_connection, None)


def ask(client, **context):
    return client.post("/api/v1/assistant/ask", json={
        "question": "Bu teslimat neden atanamadı?", "context": {"run_id": str(RUN_ID), **context},
    })


def test_unassigned_delivery_answer_uses_the_recorded_reason(client):
    test_client, _ = client
    response = ask(test_client, delivery_id="ANK-D-003")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "answered"
    assert body["provider"] == "offline_mock"
    assert "Teslimat zaman aralığına yetişilemiyor" in body["answer"]
    assert "3 teslimattan 2 atandı" in body["answer"]
    assert "Yol verisi tarihi 16.02.2024, trafik verisi kullanılmadı" in body["answer"]
    assert "Zaman aralıklı (CVRPTW)" in body["answer"]
    assert body["tool_calls"] == [
        {"name": "get_run_summary", "ok": True}, {"name": "get_delivery_exception", "ok": True},
    ]
    assert body["sources"] == [
        {"kind": "run", "id": str(RUN_ID), "label": "Çalışma 58ab7746"},
        {"kind": "delivery", "id": "ANK-D-003", "label": "Teslimat ANK-D-003"},
    ]
    assert body["context"] == {
        "run_id": str(RUN_ID), "run_revision": 7, "current_revision": 7, "stale": False,
        "delivery_id": "ANK-D-003", "vehicle_id": None,
    }


def test_assigned_delivery_and_route_timeline(client):
    test_client, _ = client
    delivery = ask(test_client, delivery_id="ANK-D-001").json()
    assert "Rota 01 (ANK-V-01) içinde 1. durak. Varış 08:41, hizmet başlangıcı 09:00." in delivery["answer"]
    route = ask(test_client, vehicle_id="ANK-V-01").json()
    assert route["status"] == "answered"
    assert "Rota 01 (ANK-V-01): 2 durak, 42,4 km, 6 sa 12 dk, yük 10/120." in route["answer"]
    assert route["sources"][-1] == {"kind": "route", "id": "ANK-V-01", "label": "Rota 01 (ANK-V-01)"}


def test_unknown_reason_is_not_invented(client):
    test_client, state = client
    state["run"]["result"]["unassigned"][0]["reason"] = "unknown"
    body = ask(test_client, delivery_id="ANK-D-003").json()
    assert "Kayıtlı gerekçe yok: Neden belirtilmedi." in body["answer"]


def test_missing_record_and_incomplete_run_report_insufficient_source(client):
    test_client, state = client
    missing = ask(test_client, vehicle_id="ANK-V-99").json()
    assert missing["status"] == "insufficient_source"
    assert missing["tool_calls"][-1] == {"name": "get_route_timeline", "ok": False}
    assert "bulunamadı" in missing["answer"]
    state["run"] = {**state["run"], "status": "running", "result": None}
    running = ask(test_client).json()
    assert running["status"] == "insufficient_source"
    assert "tamamlanmadı" in running["answer"]


def test_plan_change_marks_context_stale(client):
    test_client, state = client
    state["revision"] = 9
    body = ask(test_client, delivery_id="ANK-D-001").json()
    assert body["context"]["stale"] is True
    assert body["context"]["current_revision"] == 9


def test_request_is_strict(client):
    test_client, _ = client
    extra = test_client.post("/api/v1/assistant/ask", json={
        "question": "x", "context": {"run_id": str(RUN_ID)}, "sql": "DROP TABLE x",
    })
    assert extra.status_code == 422
    assert ask(test_client, delivery_id="bad id;").status_code == 422
    blank = test_client.post("/api/v1/assistant/ask", json={"question": "  ", "context": {"run_id": str(RUN_ID)}})
    assert blank.status_code == 422
    unknown = test_client.post("/api/v1/assistant/ask", json={"question": "x", "context": {"run_id": str(uuid4())}})
    assert unknown.status_code == 404


def test_paid_provider_is_not_enabled_without_configuration(client, monkeypatch):
    test_client, _ = client
    monkeypatch.setenv("GEOROUTE_ASSISTANT_PROVIDER", "anthropic")
    response = ask(test_client)
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "assistant_unavailable"


def test_offline_mock_makes_no_network_call(client, monkeypatch):
    test_client, _ = client

    def blocked(*_args, **_kwargs):
        raise AssertionError("network call attempted")

    monkeypatch.setattr(socket.socket, "connect", blocked)
    assert ask(test_client, delivery_id="ANK-D-003").status_code == 200


class ScriptedProvider:
    name = "offline_mock"

    def __init__(self, calls: list[ToolCall]):
        self.calls = calls

    def respond(self, conversation: Conversation, _tools: list[dict]) -> ProviderTurn:
        if not conversation.turns:
            return ProviderTurn(tool_calls=self.calls)
        return ProviderTurn(text="Yanıt.")


def test_tools_reject_unknown_names_bad_arguments_and_out_of_scope_reads():
    run = completed_run()
    request = assistant.AskRequest.model_validate({
        "question": "?", "context": {"run_id": str(RUN_ID), "delivery_id": "ANK-D-001"},
    })
    provider = ScriptedProvider([
        ToolCall("1", "run_sql", {"query": "SELECT 1"}),
        ToolCall("2", "get_run_summary", {"run_id": str(RUN_ID), "extra": 1}),
        ToolCall("3", "get_run_summary", {"run_id": str(uuid4())}),
        ToolCall("4", "get_delivery_exception", {"run_id": str(RUN_ID), "delivery_id": "ANK-D-002"}),
    ])
    original = assistant.run_record
    assistant.run_record = lambda _connection, _id: run
    try:
        body = assistant.answer(FakeConnection(7), request, provider)
    finally:
        assistant.run_record = original
    assert [call.ok for call in body.tool_calls] == [False, False, False, False]
    assert body.status == "insufficient_source"
    assert body.sources == []


def test_tool_call_limit_is_enforced():
    request = assistant.AskRequest.model_validate({"question": "?", "context": {"run_id": str(RUN_ID)}})
    provider = ScriptedProvider([ToolCall(str(index), "get_run_summary", {"run_id": str(RUN_ID)}) for index in range(5)])
    original = assistant.run_record
    assistant.run_record = lambda _connection, _id: completed_run()
    try:
        with pytest.raises(Exception) as error:
            assistant.answer(FakeConnection(7), request, provider)
    finally:
        assistant.run_record = original
    assert error.value.detail["code"] == "assistant_tool_limit"


def test_tool_schemas_are_strict_and_closed():
    for tool in assistant.TOOLS.values():
        schema = tool.spec()["input_schema"]
        assert schema["additionalProperties"] is False
        assert set(schema["required"]) == set(schema["properties"])
