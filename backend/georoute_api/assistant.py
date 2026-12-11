"""Contextual, read-only planning assistant.

The server pins the context (run, optional delivery or vehicle), exposes a fixed
allowlist of read-only tools and builds source links itself. Providers only see
tool schemas and tool outputs; they cannot write, query freely or choose scope.
The offline mock provider is deterministic and makes no network call.
"""

import os
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Annotated, Literal, Protocol
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, StringConstraints, ValidationError
from sqlalchemy import text
from sqlalchemy.engine import Connection

from georoute_api.planning import DbConnection, problem
from georoute_api.runs import run_record


ResourceId = Annotated[str, StringConstraints(strict=True, pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]  # planning.ResourceId
RunId = Annotated[str, StringConstraints(strict=True, pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")]
Question = Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1, max_length=500)]
ReasonCode = Literal["capacity_exceeded", "unreachable", "time_window_infeasible", "work_limit_exceeded", "unknown"]

MAX_TOOL_CALLS = 4
MAX_PROVIDER_ROUNDS = 3
MAX_ANSWER_CHARS = 2000

REASON_LABELS: dict[str, str] = {
    "capacity_exceeded": "Uygun araç kapasitesi yok",
    "unreachable": "Yol ağından ulaşılamıyor",
    "time_window_infeasible": "Teslimat zaman aralığına yetişilemiyor",
    "work_limit_exceeded": "Araç çalışma süresi sınırı aşılıyor",
    "unknown": "Neden belirtilmedi",
}
# Same names and formats as the web client (frontend/src/runs-api.ts).
ALGORITHM_LABELS = {
    "sequential": "Sıralı", "nearest": "En yakın komşu",
    "cvrp": "Kapasite kısıtlı (CVRP)", "vrptw": "Zaman aralıklı (CVRPTW)",
}


class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


# --- HTTP contract -----------------------------------------------------------


class AssistantContext(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_id: UUID
    delivery_id: ResourceId | None = None
    vehicle_id: ResourceId | None = None


class AskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: Question
    context: AssistantContext


class PinnedContext(Strict):
    run_id: RunId
    run_revision: int
    current_revision: int
    stale: bool
    delivery_id: ResourceId | None
    vehicle_id: ResourceId | None


class ToolCallRecord(Strict):
    name: str
    ok: bool


class Source(Strict):
    kind: Literal["run", "delivery", "route"]
    id: str
    label: str


class AskResponse(Strict):
    status: Literal["answered", "insufficient_source"]
    answer: str
    provider: Literal["offline_mock"]
    context: PinnedContext
    tool_calls: list[ToolCallRecord]
    sources: list[Source]


# --- Read-only tools ---------------------------------------------------------


class RunSummaryInput(Strict):
    run_id: RunId


class RunSummaryOutput(Strict):
    run_id: RunId
    status: Literal["queued", "running", "completed", "failed"]
    algorithm: str
    revision: int
    service_date: str
    requested_count: int | None
    assigned_count: int | None
    unassigned_count: int | None
    route_count: int | None
    total_distance_m: int | None
    total_duration_seconds: int | None
    solver_status: str | None
    road_data_date: str | None
    traffic: str | None


class DeliveryExceptionInput(Strict):
    run_id: RunId
    delivery_id: ResourceId


class DeliveryExceptionOutput(Strict):
    run_id: RunId
    delivery_id: ResourceId
    requested: bool
    assigned: bool
    vehicle_id: str | None
    route_number: int | None
    stop_number: int | None
    arrival_seconds: int | None
    service_start_seconds: int | None
    reason: ReasonCode | None


class RouteTimelineInput(Strict):
    run_id: RunId
    vehicle_id: ResourceId


class TimelineStop(Strict):
    delivery_id: str
    arrival_seconds: int
    service_start_seconds: int
    departure_seconds: int


class RouteTimelineOutput(Strict):
    run_id: RunId
    vehicle_id: ResourceId
    route_number: int
    stops: list[TimelineStop]
    distance_m: int
    duration_seconds: int
    load_units: int
    capacity_units: int
    geometry_status: Literal["available", "unavailable"]


class ToolFailure(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    input_model: type[Strict]
    output_model: type[Strict]
    run: Callable[[dict, Strict], Strict]

    def spec(self) -> dict:
        return {"name": self.name, "description": self.description, "input_schema": self.input_model.model_json_schema()}


def completed_result(run: dict) -> dict:
    if run["status"] != "completed" or not run["result"]:
        raise ToolFailure("run_not_completed")
    return run["result"]


def run_summary(run: dict, _arguments: RunSummaryInput) -> RunSummaryOutput:
    result = run["result"] if run["status"] == "completed" else None
    source = (result or {}).get("road_source") or {}
    count = (lambda key: len(result[key])) if result else (lambda _key: None)
    return RunSummaryOutput(
        run_id=str(run["id"]), status=run["status"], algorithm=run["request"]["algorithm"],
        revision=run["revision"], service_date=str(run["request"]["service_date"]),
        requested_count=count("requested_ids"), assigned_count=count("assigned_ids"),
        unassigned_count=count("unassigned"), route_count=count("routes"),
        total_distance_m=(result or {}).get("total_distance_m"),
        total_duration_seconds=(result or {}).get("total_duration_seconds"),
        solver_status=(result or {}).get("solver_status"),
        road_data_date=source.get("data_date"), traffic=source.get("traffic"),
    )


def delivery_exception(run: dict, arguments: DeliveryExceptionInput) -> DeliveryExceptionOutput:
    result = completed_result(run)
    delivery_id = arguments.delivery_id
    requested = delivery_id in result["requested_ids"]
    for number, route in enumerate(result["routes"], start=1):
        for index, stop in enumerate(route["stops"], start=1):
            if stop["delivery_id"] == delivery_id:
                return DeliveryExceptionOutput(
                    run_id=str(run["id"]), delivery_id=delivery_id, requested=requested, assigned=True,
                    vehicle_id=route["vehicle_id"], route_number=number, stop_number=index, arrival_seconds=stop["arrival_seconds"],
                    service_start_seconds=stop["service_start_seconds"], reason=None,
                )
    reason = next((item["reason"] for item in result["unassigned"] if item["delivery_id"] == delivery_id), None)
    if reason is not None and reason not in REASON_LABELS:
        reason = "unknown"
    return DeliveryExceptionOutput(
        run_id=str(run["id"]), delivery_id=delivery_id, requested=requested, assigned=False, vehicle_id=None,
        route_number=None, stop_number=None, arrival_seconds=None, service_start_seconds=None, reason=reason,
    )


def route_timeline(run: dict, arguments: RouteTimelineInput) -> RouteTimelineOutput:
    result = completed_result(run)
    number, route = next(
        ((index, item) for index, item in enumerate(result["routes"], start=1) if item["vehicle_id"] == arguments.vehicle_id),
        (None, None),
    )
    if route is None:
        raise ToolFailure("route_not_in_run")
    return RouteTimelineOutput(
        run_id=str(run["id"]), vehicle_id=arguments.vehicle_id, route_number=number,
        stops=[TimelineStop(**{key: stop[key] for key in TimelineStop.model_fields}) for stop in route["stops"]],
        distance_m=route["distance_m"], duration_seconds=route["duration_seconds"],
        load_units=route["load_units"], capacity_units=route["capacity_units"],
        geometry_status="available" if route.get("geometry") else "unavailable",
    )


TOOLS: dict[str, Tool] = {tool.name: tool for tool in (
    Tool("get_run_summary", "Sabitlenmiş çalışmanın kayıtlı özetini okur.", RunSummaryInput, RunSummaryOutput, run_summary),
    Tool(
        "get_delivery_exception", "Bir teslimatın bu çalışmadaki atamasını veya kayıtlı atanamama nedenini okur.",
        DeliveryExceptionInput, DeliveryExceptionOutput, delivery_exception,
    ),
    Tool(
        "get_route_timeline", "Bir aracın bu çalışmadaki rota zaman çizelgesini okur.",
        RouteTimelineInput, RouteTimelineOutput, route_timeline,
    ),
)}


# --- Provider interface ------------------------------------------------------


@dataclass(frozen=True)
class ToolCall:
    id: str
    name: str
    arguments: dict


@dataclass(frozen=True)
class ProviderTurn:
    text: str | None = None
    tool_calls: list[ToolCall] = field(default_factory=list)


@dataclass
class Conversation:
    """Normalized exchange shared by every provider adapter."""

    question: str
    context: dict
    turns: list[dict] = field(default_factory=list)

    def tool_results(self) -> dict[str, dict]:
        return {turn["name"]: turn["output"] for turn in self.turns if turn["role"] == "tool" and turn["ok"]}


class AssistantProvider(Protocol):
    name: str

    def respond(self, conversation: Conversation, tools: list[dict]) -> ProviderTurn: ...


class ProviderUnavailable(Exception):
    pass


def clock(seconds: int | None) -> str:
    if seconds is None:
        return "bilinmiyor"
    return f"{seconds // 3600 % 24:02d}:{seconds // 60 % 60:02d}"


def kilometres(metres: int | None) -> str:
    if metres is None:
        return "Veri yok"
    if metres < 1000:
        return f"{metres} m"
    text_ = f"{round(metres / 1000, 1):,.1f}".replace(",", " ").replace(".", ",").replace(" ", ".")
    return text_.removesuffix(",0") + " km"


def duration(seconds: int | None) -> str:
    # Floor like the client so the answer and the screen show the same value.
    if seconds is None:
        return "Veri yok"
    hours, minutes, remainder = seconds // 3600, seconds // 60 % 60, seconds % 60
    if hours:
        return f"{hours} sa {minutes} dk"
    if minutes:
        return f"{minutes} dk {remainder} sn" if remainder else f"{minutes} dk"
    return "0 dk" if seconds == 0 else f"{remainder} sn"


def day(value: str | None) -> str:
    if not value:
        return "kayıtlı değil"
    year, month, date_ = value.split("-")
    return f"{date_}.{month}.{year}"


def route_name(number: int | None, vehicle_id: str | None) -> str:
    return f"Rota {number:02d} ({vehicle_id})" if number else f"Rota ({vehicle_id})"


class OfflineMockProvider:
    """Deterministic provider for tests and offline demos. It does not interpret
    the question; it reads the pinned record through the same tool path."""

    name = "offline_mock"

    def respond(self, conversation: Conversation, tools: list[dict]) -> ProviderTurn:
        context = conversation.context
        if not any(turn["role"] == "tool" for turn in conversation.turns):
            calls = [ToolCall("call_1", "get_run_summary", {"run_id": context["run_id"]})]
            if context.get("delivery_id"):
                calls.append(ToolCall("call_2", "get_delivery_exception", {
                    "run_id": context["run_id"], "delivery_id": context["delivery_id"],
                }))
            elif context.get("vehicle_id"):
                calls.append(ToolCall("call_2", "get_route_timeline", {
                    "run_id": context["run_id"], "vehicle_id": context["vehicle_id"],
                }))
            return ProviderTurn(tool_calls=calls)
        return ProviderTurn(text=self.compose(conversation.tool_results()))

    @staticmethod
    def compose(results: dict[str, dict]) -> str:
        lines = []
        summary = results.get("get_run_summary")
        if summary:
            algorithm = ALGORITHM_LABELS.get(summary["algorithm"], summary["algorithm"])
            if summary["status"] != "completed":
                lines.append(f"{algorithm} çalışması tamamlanmadı (durum: {summary['status']}). Kayıtlı sonuç yok.")
            else:
                lines.append(
                    f"{algorithm} çalışması: {summary['requested_count']} teslimattan {summary['assigned_count']} "
                    f"atandı, {summary['unassigned_count']} atanamadı, {summary['route_count']} rota, toplam "
                    f"{kilometres(summary['total_distance_m'])} ve {duration(summary['total_duration_seconds'])}."
                )
                traffic = "trafik verisi kullanılmadı" if summary["traffic"] == "none" else "trafik durumu kayıtlı değil"
                lines.append(f"Yol verisi tarihi {day(summary['road_data_date'])}, {traffic}.")
        delivery = results.get("get_delivery_exception")
        if delivery:
            name = delivery["delivery_id"]
            if not delivery["requested"]:
                lines.append(f"{name} bu çalışmanın kapsamında değil.")
            elif delivery["assigned"]:
                lines.append(
                    f"{name} {route_name(delivery['route_number'], delivery['vehicle_id'])} içinde "
                    f"{delivery['stop_number']}. durak. "
                    f"Varış {clock(delivery['arrival_seconds'])}, hizmet başlangıcı "
                    f"{clock(delivery['service_start_seconds'])}."
                )
            elif delivery["reason"] in (None, "unknown"):
                lines.append(f"{name} atanamadı. Kayıtlı gerekçe yok: Neden belirtilmedi.")
            else:
                lines.append(f"{name} atanamadı. Kayıtlı neden: {REASON_LABELS[delivery['reason']]}.")
        route = results.get("get_route_timeline")
        if route:
            stops = route["stops"]
            span = f" İlk varış {clock(stops[0]['arrival_seconds'])}, son ayrılış {clock(stops[-1]['departure_seconds'])}." if stops else ""
            geometry = "yol ağı geometrisi var" if route["geometry_status"] == "available" else "geometri yok"
            lines.append(
                f"{route_name(route['route_number'], route['vehicle_id'])}: {len(stops)} durak, {kilometres(route['distance_m'])}, "
                f"{duration(route['duration_seconds'])}, yük {route['load_units']}/{route['capacity_units']}.{span} "
                f"Harita çizgisi: {geometry}."
            )
        return " ".join(lines)


def configured_provider() -> AssistantProvider:
    name = os.getenv("GEOROUTE_ASSISTANT_PROVIDER", "offline").strip().lower() or "offline"
    if name == "offline":
        return OfflineMockProvider()
    # A paid provider adapter is enabled only after explicit owner approval.
    raise ProviderUnavailable(name)


# --- Orchestration -----------------------------------------------------------


def execute_tool(run: dict, pinned: PinnedContext, call: ToolCall) -> tuple[bool, dict]:
    tool = TOOLS.get(call.name)
    if tool is None:
        return False, {"error": "unknown_tool"}
    try:
        arguments = tool.input_model.model_validate(call.arguments)
    except ValidationError:
        return False, {"error": "invalid_arguments"}
    # Scope: tools may only read the pinned run and the pinned record.
    if arguments.run_id != pinned.run_id:
        return False, {"error": "out_of_scope"}
    for key in ("delivery_id", "vehicle_id"):
        if hasattr(arguments, key) and getattr(arguments, key) != getattr(pinned, key):
            return False, {"error": "out_of_scope"}
    try:
        output = tool.output_model.model_validate(tool.run(run, arguments).model_dump())
    except ToolFailure as failure:
        return False, {"error": failure.code}
    return True, output.model_dump()


def sources_for(conversation: Conversation, pinned: PinnedContext) -> list[Source]:
    results = conversation.tool_results()
    sources = []
    if "get_run_summary" in results:
        sources.append(Source(kind="run", id=pinned.run_id, label=f"Çalışma {pinned.run_id[:8]}"))
    delivery = results.get("get_delivery_exception")
    if delivery and delivery["requested"]:
        sources.append(Source(kind="delivery", id=delivery["delivery_id"], label=f"Teslimat {delivery['delivery_id']}"))
    if "get_route_timeline" in results:
        route = results["get_route_timeline"]
        sources.append(Source(kind="route", id=pinned.vehicle_id, label=route_name(route["route_number"], pinned.vehicle_id)))
    return sources


def answer(connection: Connection, request: AskRequest, provider: AssistantProvider) -> AskResponse:
    run = run_record(connection, request.context.run_id)
    current = connection.execute(text("SELECT revision FROM planning_workspace WHERE singleton")).scalar_one()
    pinned = PinnedContext(
        run_id=str(run["id"]), run_revision=run["revision"], current_revision=current,
        stale=current != run["revision"],
        delivery_id=request.context.delivery_id, vehicle_id=request.context.vehicle_id,
    )
    conversation = Conversation(
        question=request.question,
        context={"run_id": pinned.run_id, "delivery_id": pinned.delivery_id, "vehicle_id": pinned.vehicle_id},
    )
    specs = [tool.spec() for tool in TOOLS.values()]
    records: list[ToolCallRecord] = []
    text_answer = None
    for _round in range(MAX_PROVIDER_ROUNDS):
        try:
            turn = provider.respond(conversation, specs)
        except Exception:  # noqa: BLE001 - provider errors are reported without internals
            raise problem(502, "assistant_provider_failed", "Asistan yanıt üretemedi. Planlama verisi etkilenmedi.") from None
        if not turn.tool_calls:
            text_answer = turn.text
            break
        for call in turn.tool_calls:
            if len(records) >= MAX_TOOL_CALLS:
                raise problem(502, "assistant_tool_limit", "Asistan araç çağrısı sınırını aştı.")
            ok, output = execute_tool(run, pinned, call)
            records.append(ToolCallRecord(name=call.name, ok=ok))
            conversation.turns.append({"role": "tool", "id": call.id, "name": call.name, "ok": ok, "output": output})
    if text_answer is None:
        raise problem(502, "assistant_no_answer", "Asistan yanıtı tamamlanmadı.")

    results = conversation.tool_results()
    summary = results.get("get_run_summary")
    record_needed = bool(pinned.delivery_id or pinned.vehicle_id)
    record_found = "get_delivery_exception" in results or "get_route_timeline" in results
    sufficient = bool(summary) and summary["status"] == "completed" and (record_found or not record_needed)
    if record_needed and not record_found:
        text_answer = f"{text_answer.strip()} Seçili kayıt bu çalışmanın kayıtlı sonucunda bulunamadı.".strip()
    if not sufficient and not text_answer.strip():
        text_answer = "Seçili kayıt için kayıtlı kaynak bulunamadı."
    return AskResponse(
        status="answered" if sufficient else "insufficient_source",
        answer=text_answer.strip()[:MAX_ANSWER_CHARS],
        provider=provider.name,
        context=pinned,
        tool_calls=records,
        sources=sources_for(conversation, pinned),
    )


router = APIRouter(prefix="/api/v1", tags=["assistant"])


@router.post("/assistant/ask", response_model=AskResponse)
def ask(request: AskRequest, connection: DbConnection) -> AskResponse:
    try:
        provider = configured_provider()
    except ProviderUnavailable:
        raise problem(503, "assistant_unavailable", "Asistan sağlayıcısı yapılandırılmadı.") from None
    return answer(connection, request, provider)
