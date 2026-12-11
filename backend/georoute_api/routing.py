"""Bounded requests against the locally hosted OSRM passenger-car graph."""

import json
import math
import os
from collections.abc import Sequence
from datetime import date
from http.client import HTTPException
from time import monotonic
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

Point = tuple[float, float]
Matrix = list[list[int | None]]
SNAP_RADIUS_METERS = 150
MAX_MATRIX_POINTS = 501
MAX_ROUTE_POINTS = MAX_MATRIX_POINTS + 1
MAX_RESPONSE_BYTES = 8 * 1024 * 1024
NEAREST_BATCH_SIZE = 10
MAX_MATRIX_REPAIR_ARCS = 16
MATRIX_REPAIR_SECONDS = 8


class RoutingUnavailable(RuntimeError):
    """OSRM is unavailable, misconfigured, or returned an invalid result."""


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


def _point(value: object) -> Point:
    if isinstance(value, (list, tuple)) and len(value) == 2:
        lon, lat = value
        if (
            type(lon) in (int, float)
            and type(lat) in (int, float)
            and -180 <= lon <= 180
            and -90 <= lat <= 90
        ):
            return float(lon), float(lat)
    raise RoutingUnavailable("Invalid road coordinates.")


def _nearest(result: object) -> Point | None:
    if isinstance(result, dict) and result.get("code") == "NoSegment":
        return None
    if isinstance(result, list) and result and isinstance(result[0], dict):
        return _point(result[0].get("location"))
    raise RoutingUnavailable("Invalid OSRM nearest response.")


def _is_cost(value: object) -> bool:
    return type(value) in (int, float) and -(2**53) < value < 2**53


def _rounded_cost(value: float) -> int:
    # OSRM emits fractional meters and seconds. Round ties upward.
    return math.floor(value + 0.5)


def _matrix_rows(value: object, size: int) -> list[list[float | None]]:
    if not isinstance(value, list) or len(value) != size:
        raise RoutingUnavailable("Invalid OSRM matrix size.")
    for row in value:
        if not isinstance(row, list) or len(row) != size:
            raise RoutingUnavailable("Invalid OSRM matrix row size.")
        if any(cell is not None and not _is_cost(cell) for cell in row):
            raise RoutingUnavailable("Invalid OSRM matrix cost.")
    return value


def _first_route(result: dict) -> dict:
    routes = result.get("routes")
    if not isinstance(routes, list) or not routes or not isinstance(routes[0], dict):
        raise RoutingUnavailable("Invalid OSRM route response.")
    return routes[0]


class RoadNetwork:
    """An OSRM adapter with a fixed graph date, without public fallbacks."""

    def __init__(self, url: str, data_date: str, *, opener=None):
        try:
            parsed = urlsplit(url)
            valid_date = date.fromisoformat(data_date).isoformat() == data_date
            valid_url = (
                parsed.scheme in ("http", "https")
                and parsed.hostname
                and parsed.username is None
                and not parsed.query
                and not parsed.fragment
            )
            parsed.port  # Validate malformed port values before a request.
        except ValueError:
            raise RoutingUnavailable("Invalid road provider configuration.") from None
        if not valid_url or not valid_date:
            raise RoutingUnavailable("Invalid road provider configuration.")
        self._url = url.rstrip("/")
        self.data_date = data_date
        self._opener = opener if opener is not None else build_opener(ProxyHandler({}), _NoRedirect())

    @classmethod
    def from_env(cls) -> "RoadNetwork | None":
        url = os.getenv("GEOROUTE_ROUTING_URL", "").strip()
        data_date = os.getenv("GEOROUTE_ROAD_DATA_DATE", "").strip()
        if not url and not data_date:
            return None
        return cls(url, data_date)

    def _request(
        self,
        service: str,
        points: Sequence[Point],
        *,
        missing: tuple[str, ...] = (),
        timeout: float = 8,
        **options,
    ) -> dict | None:
        request = Request(
            f"{self._url}/{service}/v1/driving",
            data=json.dumps({
                "coordinates": points,
                "radiuses": [SNAP_RADIUS_METERS] * len(points),
                "generate_hints": False,
                **options,
            }).encode(),
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            method="POST",
        )
        status = 200
        try:
            try:
                response = self._opener.open(request, timeout=timeout)
            except HTTPError as exc:
                status = exc.code
                response = exc
            with response:
                encoded = response.read(MAX_RESPONSE_BYTES + 1)
                if len(encoded) > MAX_RESPONSE_BYTES:
                    raise RoutingUnavailable("OSRM response exceeded its size limit.")
                payload = json.loads(encoded)
        except (OSError, ValueError, HTTPException):
            raise RoutingUnavailable("OSRM request failed.") from None
        if not isinstance(payload, dict):
            raise RoutingUnavailable("Invalid OSRM response.")
        code = payload.get("code")
        graph_date = payload.get("data_version")
        if graph_date is not None and (
            not isinstance(graph_date, str)
            or graph_date.split("T", 1)[0] != self.data_date
        ):
            raise RoutingUnavailable("OSRM graph date differs from configured data date.")
        if status in (200, 400) and code in missing:
            return None
        if status != 200 or code != "Ok":
            raise RoutingUnavailable("OSRM rejected the request.")
        return payload

    def _snap_batch(self, points: Sequence[Point]) -> list[Point | None]:
        response = self._request("nearest", points, number=1, missing=("NoSegment",))
        if response is None:
            if len(points) == 1:
                return [None]
            raise RoutingUnavailable("Invalid OSRM batch snap response.")
        results = response.get("waypoints")
        if len(points) == 1:
            return [_nearest(results)]
        if not isinstance(results, list) or len(results) != len(points):
            raise RoutingUnavailable("Invalid OSRM batch snap count.")
        return [_nearest(result) for result in results]

    def snap(self, lon: float, lat: float) -> Point | None:
        return self._snap_batch([_point((lon, lat))])[0]

    def matrix(self, points: Sequence[Point | None]) -> tuple[Matrix, Matrix]:
        size = len(points)
        if size > MAX_MATRIX_POINTS:
            raise RoutingUnavailable("Road matrix supports up to 501 locations.")
        sources = [(idx, _point(point)) for idx, point in enumerate(points) if point is not None]
        eligible = []
        for start in range(0, len(sources), NEAREST_BATCH_SIZE):
            batch = sources[start:start + NEAREST_BATCH_SIZE]
            snaps = self._snap_batch([point for _, point in batch])
            eligible.extend(item for item, snap in zip(batch, snaps, strict=True) if snap is not None)

        distances: Matrix = [[None] * size for _ in range(size)]
        durations: Matrix = [[None] * size for _ in range(size)]
        if not eligible:
            return distances, durations
        response = self._request(
            "table",
            [point for _, point in eligible],
            annotations=["duration", "distance"],
            skip_waypoints=True,
            timeout=25,
        )
        assert response is not None
        road_distances = _matrix_rows(response.get("distances"), len(eligible))
        road_durations = _matrix_rows(response.get("durations"), len(eligible))
        repairs = []
        for src, (src_index, src_point) in enumerate(eligible):
            for dst, (dst_index, dst_point) in enumerate(eligible):
                distance, duration = road_distances[src][dst], road_durations[src][dst]
                if (distance is None) != (duration is None):
                    raise RoutingUnavailable("Inconsistent OSRM matrix reachability.")
                if distance is None or duration is None:
                    continue
                if distance < 0 or duration < 0:
                    repairs.append((src_index, dst_index, src_point, dst_point))
                    if len(repairs) > MAX_MATRIX_REPAIR_ARCS:
                        raise RoutingUnavailable("Too many negative OSRM matrix costs.")
                    continue
                distances[src_index][dst_index] = _rounded_cost(distance)
                durations[src_index][dst_index] = _rounded_cost(duration)

        repair_deadline = monotonic() + MATRIX_REPAIR_SECONDS
        for src_index, dst_index, src_point, dst_point in repairs:
            remaining = repair_deadline - monotonic()
            if remaining <= 0:
                raise RoutingUnavailable("OSRM matrix repair deadline exceeded.")
            route = self._request(
                "route", [src_point, dst_point], missing=("NoRoute",),
                timeout=remaining, steps=False, overview="false",
            )
            if monotonic() >= repair_deadline:
                raise RoutingUnavailable("OSRM matrix repair deadline exceeded.")
            if route is None:
                continue
            metrics = _first_route(route)
            distance, duration = metrics.get("distance"), metrics.get("duration")
            if not _is_cost(distance) or not _is_cost(duration) or distance < 0 or duration < 0:
                raise RoutingUnavailable("Invalid OSRM route cost during matrix repair.")
            distances[src_index][dst_index] = _rounded_cost(distance)
            durations[src_index][dst_index] = _rounded_cost(duration)
        return distances, durations

    def geometry(self, points: Sequence[Point]) -> dict | None:
        if len(points) < 2:
            return None
        if len(points) > MAX_ROUTE_POINTS:
            raise RoutingUnavailable("Road geometry supports up to 502 waypoints.")
        result = self._request(
            "route",
            [_point(point) for point in points],
            geometries="geojson",
            overview="full",
            steps=False,
            missing=("NoRoute", "NoSegment"),
        )
        if result is None:
            return None
        geometry = _first_route(result).get("geometry")
        if not isinstance(geometry, dict) or geometry.get("type") != "LineString":
            raise RoutingUnavailable("Invalid OSRM geometry.")
        coordinates = geometry.get("coordinates")
        if not isinstance(coordinates, list) or len(coordinates) < 2:
            raise RoutingUnavailable("Invalid OSRM geometry coordinates.")
        return {"type": "LineString", "coordinates": [list(_point(point)) for point in coordinates]}
