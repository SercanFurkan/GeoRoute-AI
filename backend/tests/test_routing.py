import json
from io import BytesIO
from urllib.error import HTTPError, URLError

import pytest

from georoute_api.routing import RoadNetwork, RoutingUnavailable


A = (32.85, 39.92)
B = (32.86, 39.93)
C = (32.87, 39.94)
NO_SEGMENT = {"code": "NoSegment"}


class Provider:
    def __init__(self, *responses):
        self.responses = iter(responses)
        self.requests = []

    def open(self, request, *, timeout):
        assert 0 < timeout <= 30
        self.requests.append((request.full_url, request.get_method(), json.loads(request.data)))
        status, payload = next(self.responses)
        if isinstance(payload, Exception):
            raise payload
        data = BytesIO(json.dumps(payload).encode())
        if status != 200:
            raise HTTPError(request.full_url, status, "provider error", {}, data)
        return data


def snapped(point):
    return [{"location": list(point)}]


def road(provider):
    return RoadNetwork("http://osrm:5000", "2024-02-16", opener=provider)


def test_environment_enables_only_a_dated_graph(monkeypatch):
    monkeypatch.delenv("GEOROUTE_ROUTING_URL", raising=False)
    monkeypatch.delenv("GEOROUTE_ROAD_DATA_DATE", raising=False)
    assert RoadNetwork.from_env() is None

    monkeypatch.setenv("GEOROUTE_ROUTING_URL", "http://osrm:5000/")
    with pytest.raises(RoutingUnavailable):
        RoadNetwork.from_env()

    monkeypatch.setenv("GEOROUTE_ROAD_DATA_DATE", "2024-02-16")
    assert RoadNetwork.from_env().data_date == "2024-02-16"


def test_snap_reads_longitude_latitude_and_uses_bounded_radius():
    provider = Provider((200, {"code": "Ok", "waypoints": snapped(B)}))
    assert road(provider).snap(*A) == B
    [(url, method, body)] = provider.requests
    assert url == "http://osrm:5000/nearest/v1/driving"
    assert method == "POST"
    assert body["coordinates"] == [[32.85, 39.92]]
    assert body["radiuses"] == [150]


def test_no_segment_is_an_unsnappable_location():
    assert road(Provider((400, NO_SEGMENT))).snap(*A) is None


def test_directed_matrix_retains_input_indexes_and_null_arcs():
    provider = Provider(
        (200, {"code": "Ok", "waypoints": [snapped(A), NO_SEGMENT, snapped(C)]}),
        (200, {"code": "Ok", "distances": [[0, None], [87.5, 0]],
               "durations": [[0, None], [17.6, 0]]}),
    )
    distances, durations = road(provider).matrix([A, None, B, C])
    assert distances == [
        [0, None, None, None],
        [None, None, None, None],
        [None, None, None, None],
        [88, None, None, 0],
    ]
    assert durations[3][0] == 18
    assert durations[0][3] is None
    path, method, body = provider.requests[-1]
    assert path == "http://osrm:5000/table/v1/driving" and method == "POST"
    assert body["coordinates"] == [list(A), list(C)]
    assert set(body["annotations"]) == {"duration", "distance"}
    assert "fallback_speed" not in body


def test_matrix_preflights_up_to_501_locations_in_bounded_nearest_batches():
    points = [(32.6 + idx * 0.0001, 39.9) for idx in range(501)]
    valid_result = {"code": "Ok", "waypoints": [snapped(B)] * 10}
    zeros = [[0] * 501] * 501
    provider = Provider(
        *((200, valid_result) for _ in range(50)),
        (200, {"code": "Ok", "waypoints": snapped(B)}),
        (200, {"code": "Ok", "distances": zeros, "durations": zeros}),
    )
    distances, durations = road(provider).matrix(points)
    assert len(distances) == len(durations) == 501
    assert len(distances[-1]) == 501
    assert len(provider.requests[-1][2]["coordinates"]) == 501


@pytest.mark.parametrize("payload", [
    {"code": "Ok", "distances": [[0]], "durations": [[0]]},
    {"code": "Ok", "distances": [[0, None], [10, 0]], "durations": [[0, 5], [5, 0]]},
    {"code": "Ok", "distances": [[0, float("nan")], [10, 0]], "durations": [[0, 5], [5, 0]]},
])
def test_malformed_matrix_is_a_provider_failure(payload):
    provider = Provider((200, {"code": "Ok", "waypoints": [snapped(A), snapped(B)]}), (200, payload))
    with pytest.raises(RoutingUnavailable):
        road(provider).matrix([A, B])


def test_negative_directed_costs_are_replaced_only_by_measured_route_costs():
    provider = Provider(
        (200, {"code": "Ok", "waypoints": [snapped(A), snapped(B), snapped(C)]}),
        (200, {"code": "Ok", "distances": [[0, -0.1, None], [12.1, 0, 40], [10, 20, 0]],
               "durations": [[0, 0, None], [2, 0, 5], [2, -0.1, 0]]}),
        (200, {"code": "Ok", "routes": [{"distance": 25.1, "duration": 2.6}]}),
        (200, {"code": "Ok", "routes": [{"distance": 52.8, "duration": 8.1}]}),
    )
    distances, durations = road(provider).matrix([A, B, C])
    assert distances == [[0, 25, None], [12, 0, 40], [10, 53, 0]]
    assert durations == [[0, 3, None], [2, 0, 5], [2, 8, 0]]
    first_repair, second_repair = provider.requests[2:]
    assert first_repair[0].endswith("/route/v1/driving")
    assert first_repair[2]["coordinates"] == [list(A), list(B)]
    assert second_repair[2]["coordinates"] == [list(C), list(B)]
    assert first_repair[2]["overview"] == "false"


def test_only_proven_no_route_yields_null_during_repair():
    provider = Provider(
        (200, {"code": "Ok", "waypoints": [snapped(A), snapped(B)]}),
        (200, {"code": "Ok", "distances": [[0, -0.1], [10, 0]], "durations": [[0, 0], [5, 0]]}),
        (400, {"code": "NoRoute"}),
    )
    assert road(provider).matrix([A, B]) == ([[0, None], [10, 0]], [[0, None], [5, 0]])


@pytest.mark.parametrize(("status", "result"), [
    (400, NO_SEGMENT),
    (200, {"code": "Ok", "routes": [{"distance": -0.1, "duration": 1}]}),
    (200, {"code": "Ok", "routes": [{"distance": 10}]}),
])
def test_invalid_or_unproven_route_repair_fails_matrix(status, result):
    provider = Provider(
        (200, {"code": "Ok", "waypoints": [snapped(A), snapped(B)]}),
        (200, {"code": "Ok", "distances": [[0, -0.1], [10, 0]], "durations": [[0, 0], [5, 0]]}),
        (status, result),
    )
    with pytest.raises(RoutingUnavailable):
        road(provider).matrix([A, B])
    assert len(provider.requests) == 3


def test_excess_negative_matrix_arcs_reject_without_route_requests():
    points = [(32.85 + index * 0.01, 39.92) for index in range(5)]
    provider = Provider(
        (200, {"code": "Ok", "waypoints": [snapped(point) for point in points]}),
        (200, {"code": "Ok", "distances": [[-0.1] * 5 for _ in points],
               "durations": [[0] * 5 for _ in points]}),
    )
    with pytest.raises(RoutingUnavailable):
        road(provider).matrix(points)
    assert len(provider.requests) == 2


def test_geometry_returns_ordered_road_linestring():
    line = {"type": "LineString", "coordinates": [list(A), list(C), list(B)]}
    provider = Provider((200, {"code": "Ok", "routes": [{"geometry": line}]}))
    assert road(provider).geometry([A, B]) == line
    (_, _, body), = provider.requests
    assert body["coordinates"] == [list(A), list(B)]
    assert body["geometries"] == "geojson" and body["overview"] == "full"


def test_no_route_is_missing_geometry():
    assert road(Provider((400, {"code": "NoRoute"}))).geometry([A, B]) is None


@pytest.mark.parametrize(("status", "payload"), [
    (0, URLError("secret upstream URL with precise coordinates")),
    (400, {"code": "TooBig"}),
    (500, {"code": "NoSegment"}),
    (200, {"code": "Ok", "waypoints": [{"location": [32.85, 100]}]}),
    (200, {"code": "Ok", "waypoints": snapped(A), "data_version": "2022-02-16T01:00:00Z"}),
])
def test_provider_failures_remain_distinct_from_unreachable_locations(status, payload):
    with pytest.raises(RoutingUnavailable) as error:
        road(Provider((status, payload))).snap(*A)
    assert "secret" not in str(error.value)
