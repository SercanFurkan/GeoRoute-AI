from typing import Annotated

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from georoute_api import routing

router = APIRouter(prefix="/api/v1/routing", tags=["Road network"])
Longitude = Annotated[float, Field(ge=-180, le=180, allow_inf_nan=False)]
Latitude = Annotated[float, Field(ge=-90, le=90, allow_inf_nan=False)]
Coordinate = tuple[Longitude, Latitude]


class Point(BaseModel):
    longitude: Longitude
    latitude: Latitude


class MatrixPoints(BaseModel):
    points: list[Coordinate] = Field(min_length=1, max_length=501)


class GeometryPoints(BaseModel):
    points: list[Coordinate] = Field(min_length=2, max_length=502)


def unavailable() -> HTTPException:
    return HTTPException(503, {"code": "routing_unavailable", "message": "Yerel yol ağına erişilemiyor."})


def road_network():
    try:
        network = routing.RoadNetwork.from_env()
    except routing.RoutingUnavailable:
        raise unavailable() from None
    if network is None:
        raise unavailable()
    return network


@router.post("/snap")
def snap(point: Point):
    network = road_network()
    try:
        result = network.snap(point.longitude, point.latitude)
    except routing.RoutingUnavailable:
        raise unavailable() from None
    return {"status": "snapped" if result is not None else "unreachable", "point": result, "data_date": network.data_date}


@router.post("/matrix")
def matrix(body: MatrixPoints):
    network = road_network()
    try:
        distances, durations = network.matrix(body.points)
    except routing.RoutingUnavailable:
        raise unavailable() from None
    return {"distances": distances, "durations": durations, "data_date": network.data_date}


@router.post("/geometry")
def geometry(body: GeometryPoints):
    network = road_network()
    try:
        result = network.geometry(body.points)
    except routing.RoutingUnavailable:
        raise unavailable() from None
    return {"geometry": result, "data_date": network.data_date}
