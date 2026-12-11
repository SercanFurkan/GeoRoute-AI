import csv
import io
import json
import os
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, field_validator, model_validator
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import NullPool

from georoute_api.settings import Settings


ResourceId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Source = Literal["manual", "import", "synthetic"]
Second = Annotated[int, Field(strict=True, ge=0, le=86400)]
Units = Annotated[int, Field(strict=True, ge=0, le=2147483647)]
Longitude = Annotated[float, Field(strict=True, ge=-180, le=180, allow_inf_nan=False)]
Latitude = Annotated[float, Field(strict=True, ge=-90, le=90, allow_inf_nan=False)]
RevisionHeader = Annotated[str | None, Header(alias="X-Workspace-Revision")]


class ResourceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: ResourceId
    name: Name

    @field_validator("name")
    @classmethod
    def valid_database_text(cls, value: str) -> str:
        try:
            value.encode("utf-8")
        except UnicodeEncodeError:
            raise ValueError("Geçersiz metin.") from None
        if "\x00" in value:
            raise ValueError("Geçersiz metin.")
        return value


class DepotInput(ResourceInput):
    longitude: Longitude
    latitude: Latitude


class DeliveryInput(DepotInput):
    demand_units: Units
    service_seconds: Second
    window_start_seconds: Second
    window_end_seconds: Second

    @model_validator(mode="after")
    def ordered_window(self):
        if self.window_start_seconds >= self.window_end_seconds:
            raise ValueError("Zaman aralığının sonu başlangıcından sonra olmalı.")
        return self


class VehicleInput(ResourceInput):
    start_depot_id: ResourceId
    end_depot_id: ResourceId
    capacity_units: Units = Field(gt=0)
    shift_start_seconds: Second
    shift_end_seconds: Second
    max_work_seconds: Second = Field(gt=0)

    @model_validator(mode="after")
    def valid_shift(self):
        shift_seconds = self.shift_end_seconds - self.shift_start_seconds
        if shift_seconds <= 0:
            raise ValueError("Vardiya sonu başlangıcından sonra olmalı.")
        if self.max_work_seconds > shift_seconds:
            raise ValueError("Çalışma süresi vardiya süresini aşamaz.")
        return self


class Depot(DepotInput):
    source: Source


class Delivery(DeliveryInput):
    source: Source


class Vehicle(VehicleInput):
    source: Source


class Workspace(BaseModel):
    revision: int
    deliveries: list[Delivery]
    depots: list[Depot]
    vehicles: list[Vehicle]


class ImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    format: Literal["csv", "geojson"]
    content: str


class ImportRow(BaseModel):
    row: int
    id: str | None
    status: Literal["valid", "duplicate", "invalid"]
    message: str


class ImportResult(BaseModel):
    rows: list[ImportRow]
    valid_count: int
    imported_count: int


router = APIRouter(prefix="/api/v1", tags=["planning"])


def problem(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status, detail={"code": code, "message": message})


def get_connection() -> Iterator[Connection]:
    url = Settings().postgresql_url()
    if url is None:
        raise problem(503, "database_unavailable", "Planlama veritabanı kullanılamıyor.")
    try:
        engine = create_engine(url, poolclass=NullPool, connect_args={"connect_timeout": 3})
    except (SQLAlchemyError, ValueError):
        raise problem(503, "database_unavailable", "Planlama veritabanı kullanılamıyor.") from None

    try:
        with engine.begin() as connection:
            connection.execute(text("SET LOCAL statement_timeout = '10s'"))
            yield connection
    except SQLAlchemyError:
        raise problem(503, "database_unavailable", "Planlama veritabanı kullanılamıyor.") from None
    finally:
        engine.dispose()


DbConnection = Annotated[Connection, Depends(get_connection, scope="function")]
ResourceTable = Literal["deliveries", "depots", "vehicles"]
RESOURCE_MODELS = {"deliveries": DeliveryInput, "depots": DepotInput, "vehicles": VehicleInput}
POINT = "ST_SetSRID(ST_MakePoint(:longitude, :latitude), 4326)"


def revision_for_write(connection: Connection, expected_revision: str | None) -> int:
    current = connection.execute(text(
        "SELECT revision FROM planning_workspace WHERE singleton FOR UPDATE"
    )).scalar_one()
    if expected_revision is not None:
        header = expected_revision.strip()
        if not re.fullmatch(r"[0-9]{1,19}", header):
            raise problem(422, "invalid_revision", "Plan revizyonu geçersiz.")
        if current != int(header):
            raise problem(409, "revision_conflict", "Plan değişti. Güncel verileri açın.")
    return current


def bump_revision(connection: Connection) -> None:
    connection.execute(text("UPDATE planning_workspace SET revision = revision + 1 WHERE singleton"))


def resource_columns(table: ResourceTable) -> str:
    fields = RESOURCE_MODELS[table].model_fields
    selection = {"longitude": "ST_X(location) AS longitude", "latitude": "ST_Y(location) AS latitude"}
    return ", ".join([*(selection.get(field, field) for field in fields), "source"])


def resource_records(connection: Connection, table: ResourceTable) -> list[dict]:
    active = " WHERE NOT deleted" if table == "deliveries" else ""
    return [
        dict(row)
        for row in connection.execute(text(
            f"SELECT {resource_columns(table)} FROM {table}{active} ORDER BY id COLLATE \"C\""
        )).mappings()
    ]


def workspace_snapshot(connection: Connection) -> dict:
    """Hold a shared revision lock until the caller's transaction closes."""
    revision = connection.execute(text(
        "SELECT revision FROM planning_workspace WHERE singleton FOR SHARE"
    )).scalar_one()
    return {
        "revision": revision,
        "deliveries": resource_records(connection, "deliveries"),
        "depots": resource_records(connection, "depots"),
        "vehicles": resource_records(connection, "vehicles"),
    }


def insert_resource(
    connection: Connection,
    table: ResourceTable,
    record: ResourceInput,
    source: Source,
) -> dict | None:
    values = record.model_dump()
    columns = [field for field in values if field not in {"longitude", "latitude"}]
    bind_values = [f":{field}" for field in columns]
    if "longitude" in values:
        columns.append("location")
        bind_values.append(POINT)
    columns.append("source")
    bind_values.append(":source")
    row = connection.execute(
        text(
            f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join(bind_values)}) "
            f"ON CONFLICT (id) DO NOTHING RETURNING {resource_columns(table)}"
        ),
        {**values, "source": source},
    ).mappings().one_or_none()
    return dict(row) if row is not None else None


def require_vehicle_depots(connection: Connection, vehicle: VehicleInput) -> None:
    depots = connection.execute(
        text("SELECT id FROM depots WHERE id IN (:start, :end)"),
        {"start": vehicle.start_depot_id, "end": vehicle.end_depot_id},
    ).scalars().all()
    if set(depots) != {vehicle.start_depot_id, vehicle.end_depot_id}:
        raise problem(422, "invalid_depot", "Başlangıç ve bitiş depoları mevcut olmalı.")


def create_resource(
    connection: Connection, table: ResourceTable, record: ResourceInput, expected_revision: str | None
) -> dict:
    revision_for_write(connection, expected_revision)
    if isinstance(record, VehicleInput):
        require_vehicle_depots(connection, record)
    created = insert_resource(connection, table, record, "manual")
    if created is None:
        raise problem(409, "duplicate_id", "Bu kimliğe sahip bir kayıt zaten var.")
    bump_revision(connection)
    return created


def update_resource(
    connection: Connection, table: ResourceTable, id: str, record: ResourceInput,
    expected_revision: str | None,
) -> dict:
    if record.id != id:
        raise problem(422, "id_mismatch", "Kayıt kimliği değiştirilemez.")
    revision_for_write(connection, expected_revision)
    if isinstance(record, VehicleInput):
        require_vehicle_depots(connection, record)
    values = record.model_dump()
    assignments = [f"{field} = :{field}" for field in values if field not in {"id", "longitude", "latitude"}]
    if "longitude" in values:
        assignments.append(f"location = {POINT}")
    active = " AND NOT deleted" if table == "deliveries" else ""
    row = connection.execute(text(
        f"UPDATE {table} SET {', '.join(assignments)} WHERE id = :id{active} "
        f"RETURNING {resource_columns(table)}"
    ), values).mappings().one_or_none()
    if row is None:
        raise problem(404, "resource_not_found", "Kayıt bulunamadı.")
    bump_revision(connection)
    return dict(row)


def delete_resource(
    connection: Connection, table: ResourceTable, id: str, expected_revision: str | None
) -> None:
    revision_for_write(connection, expected_revision)
    if table == "depots" and connection.execute(text(
        "SELECT 1 FROM vehicles WHERE :id IN (start_depot_id, end_depot_id) LIMIT 1"
    ), {"id": id}).first():
        raise problem(409, "depot_in_use", "Depo bir araca bağlı.")
    if table == "deliveries":
        statement = "UPDATE deliveries SET deleted = true WHERE id = :id AND NOT deleted RETURNING id"
    else:
        statement = f"DELETE FROM {table} WHERE id = :id RETURNING id"
    removed = connection.execute(text(statement), {"id": id}).scalar_one_or_none()
    if removed is None:
        raise problem(404, "resource_not_found", "Kayıt bulunamadı.")
    bump_revision(connection)


@router.get("/workspace", response_model=Workspace)
def get_workspace(connection: DbConnection) -> dict:
    return workspace_snapshot(connection)


@router.get("/deliveries", response_model=list[Delivery])
def list_deliveries(connection: DbConnection) -> list[dict]:
    return resource_records(connection, "deliveries")


@router.post("/deliveries", response_model=Delivery, status_code=201)
def create_delivery(
    record: DeliveryInput, connection: DbConnection, expected_revision: RevisionHeader = None
) -> dict:
    return create_resource(connection, "deliveries", record, expected_revision)


@router.put("/deliveries/{id}", response_model=Delivery)
def update_delivery(
    id: ResourceId, record: DeliveryInput, connection: DbConnection, expected_revision: RevisionHeader = None
) -> dict:
    return update_resource(connection, "deliveries", id, record, expected_revision)


@router.delete("/deliveries/{id}", status_code=204)
def delete_delivery(id: ResourceId, connection: DbConnection, expected_revision: RevisionHeader = None) -> None:
    delete_resource(connection, "deliveries", id, expected_revision)


@router.get("/depots", response_model=list[Depot])
def list_depots(connection: DbConnection) -> list[dict]:
    return resource_records(connection, "depots")


@router.post("/depots", response_model=Depot, status_code=201)
def create_depot(record: DepotInput, connection: DbConnection, expected_revision: RevisionHeader = None) -> dict:
    return create_resource(connection, "depots", record, expected_revision)


@router.put("/depots/{id}", response_model=Depot)
def update_depot(
    id: ResourceId, record: DepotInput, connection: DbConnection, expected_revision: RevisionHeader = None
) -> dict:
    return update_resource(connection, "depots", id, record, expected_revision)


@router.delete("/depots/{id}", status_code=204)
def delete_depot(id: ResourceId, connection: DbConnection, expected_revision: RevisionHeader = None) -> None:
    delete_resource(connection, "depots", id, expected_revision)


@router.get("/vehicles", response_model=list[Vehicle])
def list_vehicles(connection: DbConnection) -> list[dict]:
    return resource_records(connection, "vehicles")


@router.post("/vehicles", response_model=Vehicle, status_code=201)
def create_vehicle(
    record: VehicleInput, connection: DbConnection, expected_revision: RevisionHeader = None
) -> dict:
    return create_resource(connection, "vehicles", record, expected_revision)


@router.put("/vehicles/{id}", response_model=Vehicle)
def update_vehicle(
    id: ResourceId, record: VehicleInput, connection: DbConnection, expected_revision: RevisionHeader = None
) -> dict:
    return update_resource(connection, "vehicles", id, record, expected_revision)


@router.delete("/vehicles/{id}", status_code=204)
def delete_vehicle(id: ResourceId, connection: DbConnection, expected_revision: RevisionHeader = None) -> None:
    delete_resource(connection, "vehicles", id, expected_revision)


MAX_IMPORT_ROWS = 500
MAX_IMPORT_BYTES = 2 * 1024 * 1024
DELIVERY_COLUMNS = set(DeliveryInput.model_fields)
CSV_FLOAT_FIELDS = {"longitude", "latitude"}
CSV_INT_FIELDS = DELIVERY_COLUMNS - CSV_FLOAT_FIELDS - {"id", "name"}


def csv_rows(content: str) -> Iterator[tuple[int, dict]]:
    try:
        reader = csv.reader(io.StringIO(content.removeprefix("\ufeff"), newline=""), strict=True)
        header = next(reader, [])
        if set(header) != DELIVERY_COLUMNS or len(header) != len(DELIVERY_COLUMNS):
            raise problem(422, "invalid_import", "CSV sütunları teslimat şablonuna uymuyor.")
        row_number = reader.line_num + 1
        for cells in reader:
            if cells:
                row = dict(zip(header, cells))
                if len(header) != len(cells):
                    row["invalid_column_count"] = True
                yield row_number, row
            row_number = reader.line_num + 1
    except csv.Error:
        raise problem(422, "invalid_import", "CSV dosyası okunamadı.") from None


def geojson_rows(content: str) -> Iterator[tuple[int, dict]]:
    try:
        document = json.loads(content)
    except (ValueError, RecursionError):
        raise problem(422, "invalid_import", "GeoJSON dosyası okunamadı.") from None
    if (
        not isinstance(document, dict) or document.get("type") != "FeatureCollection"
        or not isinstance(document.get("features"), list) or "crs" in document
    ):
        raise problem(422, "invalid_import", "WGS84 GeoJSON FeatureCollection bekleniyor.")

    for number, feature in enumerate(document["features"], start=1):
        if not isinstance(feature, dict):
            yield number, {}
            continue
        properties = feature.get("properties")
        if not isinstance(properties, dict):
            yield number, {}
            continue
        geometry = feature.get("geometry")
        coordinates = geometry.get("coordinates") if isinstance(geometry, dict) else None
        if (
            feature.get("type") == "Feature"
            and isinstance(geometry, dict)
            and geometry.get("type") == "Point"
            and isinstance(coordinates, list) and len(coordinates) == 2
            and "crs" not in feature and "crs" not in geometry
            and not (CSV_FLOAT_FIELDS & properties.keys())
        ):
            yield number, {**properties, "longitude": coordinates[0], "latitude": coordinates[1]}
        else:
            yield number, {"id": properties.get("id")}


def import_records(request: ImportRequest) -> list[tuple[ImportRow, DeliveryInput | None]]:
    try:
        byte_count = len(request.content.encode("utf-8"))
    except UnicodeEncodeError:
        raise problem(422, "invalid_import", "Dosyada geçersiz metin var.") from None
    if byte_count > MAX_IMPORT_BYTES:
        raise problem(413, "import_too_large", "Dosya 2 MiB sınırını aşıyor.")

    result = []
    rows = csv_rows(request.content) if request.format == "csv" else geojson_rows(request.content)
    for number, row in rows:
        if len(result) >= MAX_IMPORT_ROWS:
            raise problem(422, "import_row_limit", "Dosya en fazla 500 satır içerebilir.")
        display_id = row.get("id")
        id_ = display_id if isinstance(display_id, str) and re.fullmatch(
            r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}", display_id
        ) else None
        try:
            if request.format == "csv":
                row = {
                    key: float(value) if key in CSV_FLOAT_FIELDS
                    else int(value) if key in CSV_INT_FIELDS else value
                    for key, value in row.items()
                }
            delivery = DeliveryInput.model_validate(row)
        except (ValidationError, ValueError, OverflowError):
            entry = ImportRow(row=number, id=id_, status="invalid", message="Teslimat alanları geçersiz.")
            result.append((entry, None))
            continue
        entry = ImportRow(row=number, id=delivery.id, status="valid", message="Eklenebilir.")
        result.append((entry, delivery))
    return result


def process_import(
    connection: Connection,
    request: ImportRequest,
    *,
    commit: bool,
    expected_revision: str | None = None,
) -> ImportResult:
    records = import_records(request)
    if commit:
        revision_for_write(connection, expected_revision)
    existing = set(connection.execute(text("SELECT id FROM deliveries")).scalars())
    rows = []
    valid_count = imported_count = 0
    for entry, delivery in records:
        if delivery is not None:
            if delivery.id in existing:
                entry.status = "duplicate"
                entry.message = "Bu kimlik zaten var."
            else:
                existing.add(delivery.id)
                valid_count += 1
                if commit:
                    insert_resource(connection, "deliveries", delivery, "import")
                    imported_count += 1
                    entry.message = "Eklendi."
        rows.append(entry)
    if imported_count:
        bump_revision(connection)
    return ImportResult(rows=rows, valid_count=valid_count, imported_count=imported_count)


@router.post("/imports/preview")
def preview_import(request: ImportRequest, connection: DbConnection) -> ImportResult:
    return process_import(connection, request, commit=False)


@router.post("/imports/commit")
def commit_import(
    request: ImportRequest, connection: DbConnection, expected_revision: RevisionHeader = None
) -> ImportResult:
    return process_import(connection, request, commit=True, expected_revision=expected_revision)


def demo_records() -> Iterator[tuple[ResourceTable, ResourceInput]]:
    default_path = Path(__file__).resolve().parents[2] / "data" / "demo" / "ankara-100.json"
    path = Path(os.environ.get("GEOROUTE_DEMO_PATH", default_path))
    try:
        demo = json.loads(path.read_text(encoding="utf-8"))
        if demo["data_source"] != "synthetic":
            raise ValueError("Demo must be synthetic")
        depot = demo["depot"]
        yield "depots", DepotInput(id=depot["id"], name="Ankara örnek deposu", **depot["location"])
        for vehicle in demo["vehicles"]:
            work_seconds = vehicle["shift_end_seconds"] - vehicle["shift_start_seconds"]
            yield "vehicles", VehicleInput(
                **vehicle, name=f"Örnek araç {vehicle['id']}", max_work_seconds=work_seconds
            )
        for delivery in demo["deliveries"]:
            fields = {key: val for key, val in delivery.items() if key in DELIVERY_COLUMNS}
            yield "deliveries", DeliveryInput(
                **fields, **delivery["location"], name=f"{delivery['district']} {delivery['id']}"
            )
    except (OSError, ValueError, KeyError, TypeError):
        raise problem(503, "demo_unavailable", "Örnek veri yüklenemiyor.") from None


@router.post("/demo", response_model=Workspace)
def load_demo(connection: DbConnection, expected_revision: RevisionHeader = None) -> dict:
    records = list(demo_records())
    revision_for_write(connection, expected_revision)
    changed = False
    for table, record in records:
        if insert_resource(connection, table, record, "synthetic") is not None:
            changed = True
        elif connection.execute(
            text(f"SELECT source FROM {table} WHERE id = :id"), {"id": record.id}
        ).scalar_one() != "synthetic":
            raise problem(409, "demo_identity_conflict", "Örnek kimliği mevcut bir kayıtla çakışıyor.")
    if changed:
        bump_revision(connection)
    return workspace_snapshot(connection)
