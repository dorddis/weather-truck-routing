import pytest
from django.core.cache import cache

from planner import routing
from planner.geo import cumulative_mi, decode_polyline
from planner.http import ServiceError
from planner.routing import NoRouteError, Route, find_routes, is_acceptable
from tests.fakes import DESTINATION, NORTH, ORIGIN, FakeServices, encode, line

NORTHERN_CITY = (41.0, -98.0)


def route(*corners: tuple[float, float], hours: float = 4) -> Route:
    points = line(*corners)
    miles = cumulative_mi(points)
    return Route(points, miles, [m / miles[-1] * hours * 3600 for m in miles], "I-80")


def test_decode_polyline_example_from_google() -> None:
    assert decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5) == [
        (38.5, -120.2),
        (40.7, -120.95),
        (43.252, -126.453),
    ]


def test_decode_polyline_with_precision_6() -> None:
    assert decode_polyline(encode(NORTH, 6), 6) == [(round(a, 6), round(b, 6)) for a, b in NORTH]


def test_three_routes_fastest_first() -> None:
    found = find_routes(ORIGIN, DESTINATION)
    assert (found.profile, found.note, len(found.routes)) == ("truck", None, 3)
    assert found.routes[0].roads == "I-80"
    times = [r.duration_s for r in found.routes]
    assert times == sorted(times)


def test_same_question_same_answer() -> None:
    first = find_routes(ORIGIN, DESTINATION)
    cache.clear()
    assert find_routes(ORIGIN, DESTINATION) == first


def test_second_request_uses_the_cache(services: FakeServices) -> None:
    find_routes(ORIGIN, DESTINATION)
    calls = len(services.calls)
    find_routes(ORIGIN, DESTINATION)
    assert len(services.calls) == calls


def test_missing_third_route_is_explained(services: FakeServices) -> None:
    services.roads = services.roads[:1]
    found = find_routes(ORIGIN, DESTINATION)
    assert len(found.routes) == 1
    assert found.note is not None
    assert "Only 1 sensible route found" in found.note


def test_nearly_the_same_road_is_not_an_alternative() -> None:
    almost = route(ORIGIN, (40.005, -98.0), DESTINATION, hours=4.1)
    assert not is_acceptable(almost, [route(ORIGIN, DESTINATION)])


def test_a_slow_detour_is_not_an_alternative() -> None:
    fastest = route(ORIGIN, DESTINATION)
    assert is_acceptable(route(ORIGIN, NORTHERN_CITY, DESTINATION, hours=5.9), [fastest])
    assert not is_acceptable(route(ORIGIN, NORTHERN_CITY, DESTINATION, hours=6.1), [fastest])


def test_doubling_back_is_not_an_alternative() -> None:
    fastest = route(ORIGIN, DESTINATION)
    spur = route(ORIGIN, NORTHERN_CITY, (41.2, -98.0), NORTHERN_CITY, DESTINATION, hours=5)
    assert not is_acceptable(spur, [fastest])


def test_car_profile_is_labelled_when_the_truck_router_is_down(
    services: FakeServices, monkeypatch: pytest.MonkeyPatch
) -> None:
    services.down = {"valhalla": 503}
    monkeypatch.setattr(routing, "_osrm", lambda places, via: [route(*places)])
    found = find_routes(ORIGIN, DESTINATION)
    assert found.profile == "car"
    assert found.note is not None
    assert "truck router is not answering" in found.note


def test_both_routers_down(services: FakeServices) -> None:
    services.down = {"valhalla": 503, "project-osrm": 503}
    with pytest.raises(ServiceError):
        find_routes(ORIGIN, DESTINATION)


def test_no_road_between_the_places(services: FakeServices) -> None:
    services.roads = []
    with pytest.raises(NoRouteError):
        find_routes(ORIGIN, DESTINATION)
