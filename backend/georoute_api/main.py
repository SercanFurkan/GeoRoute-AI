from typing import Literal
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine, URL
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.pool import NullPool

from georoute_api.settings import Settings
from georoute_api import assistant, gis_routes, planning, runs


class LivenessStatus(BaseModel):
    status: Literal["ok"]


class ReadinessStatus(BaseModel):
    status: Literal["ready"]


class UnavailableStatus(BaseModel):
    status: Literal["unavailable"]


app = FastAPI(title="GeoRoute AI API", version="0.2.0", lifespan=runs.lifespan)
app.include_router(planning.router)
app.include_router(gis_routes.router)
app.include_router(runs.router)
app.include_router(assistant.router)


@app.exception_handler(RequestValidationError)
async def safe_validation_error(_request: Request, error: RequestValidationError):
    # Values can contain raw addresses or floats that cannot be serialized as JSON.
    fields = [{key: item[key] for key in ("type", "loc", "msg")} for item in error.errors()]
    return JSONResponse({"detail": fields}, status_code=422)


@app.middleware("http")
async def restrict_browser_writes(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin is not None and request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        try:
            supplied = urlsplit(origin)
            trusted = supplied.scheme == request.url.scheme and supplied.netloc == request.headers.get("host")
        except ValueError:
            trusted = False
        if not trusted:
            return JSONResponse(
                {"detail": {"code": "untrusted_origin", "message": "İstek bu çalışma alanından gelmedi."}},
                status_code=403,
            )
    return await call_next(request)


def create_database_engine(url: URL) -> Engine:
    return create_engine(
        url,
        poolclass=NullPool,
        connect_args={"connect_timeout": 3, "options": "-c statement_timeout=3000"},
    )


def check_postgis() -> bool:
    database_url = Settings().postgresql_url()
    if database_url is None:
        return False

    try:
        engine = create_database_engine(database_url)
    except (SQLAlchemyError, ValueError):
        return False

    try:
        with engine.connect() as connection:
            version = connection.execute(text("SELECT PostGIS_Version()")).scalar_one()
            return isinstance(version, str) and bool(version.strip())
    except SQLAlchemyError:
        return False
    finally:
        engine.dispose()


@app.get("/api/v1/health")
async def health() -> LivenessStatus:
    return LivenessStatus(status="ok")


@app.get(
    "/api/v1/ready",
    response_model=ReadinessStatus,
    responses={503: {"model": UnavailableStatus, "description": "Database unavailable"}},
)
def ready() -> ReadinessStatus | JSONResponse:
    if check_postgis():
        return ReadinessStatus(status="ready")

    return JSONResponse(
        status_code=503,
        content=UnavailableStatus(status="unavailable").model_dump(),
    )
