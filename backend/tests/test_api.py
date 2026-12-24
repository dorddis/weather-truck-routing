"""The API as the browser sees it, with fake services behind it."""

from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from django.test import Client

from tests.fakes import FakeServices


def six_o_clock(days_ahead: int) -> str:
    return (datetime.now(UTC) + timedelta(days=days_ahead)).strftime("%Y-%m-%dT06:00")


TRIP = {
    "origin": "40.0,-100.0",
    "destination": "40.0,-96.0",
    "depart": six_o_clock(2),
    "load": "42000",
    "every": "25",
}


def get(path: str, **changes: str) -> tuple[int, dict[str, Any]]:
    response = Client().get(f"/api/{path}", TRIP | changes)
    return response.status_code, response.json()


def windy_north(lat: float, lon: float, time: int) -> dict[str, float | None]:
    return {"wind_speed_10m": 47.0 if lat > 40.5 else 26.0 if lat < 39.5 else 10.0}


def test_plan(services: FakeServices) -> None:
    services.weather = windy_north
    status, plan = get("plan")
    assert status == 200
    assert [route["worst_level"] for route in plan["routes"]] == [1, 5, 2]  # 47 mph, 42,000 lb.
    recommendation = plan["recommendation"]
    assert recommendation["order"] == ["A", "C", "B"]
    assert recommendation["can_travel"] is True
    assert recommendation["decided_by"] == "Lowest average risk"
    for route in plan["routes"]:
        assert sum(route["miles_by_level"]) == pytest.approx(route["distance_mi"], abs=0.3)
        assert route["arrival"] == route["checkpoints"][-1]["eta"]


def test_load_decides_between_severe_and_no_travel(services: FakeServices) -> None:
    services.weather = windy_north
    _, plan = get("plan", load="30000")
    assert plan["routes"][1]["worst_level"] == 4


def test_do_not_leave_when_every_route_has_no_travel_miles(services: FakeServices) -> None:
    services.weather = lambda lat, lon, time: {"wind_speed_10m": 60.0}
    _, plan = get("plan")
    assert plan["recommendation"]["can_travel"] is False


def test_weather_is_read_at_the_arrival_time(services: FakeServices) -> None:
    """The wind equals the hour of the day, so each checkpoint shows when it was sampled."""
    services.weather = lambda lat, lon, time: {
        "wind_speed_10m": datetime.fromtimestamp(time, UTC).hour
    }
    _, plan = get("plan")
    for checkpoint in plan["routes"][0]["checkpoints"]:
        eta = datetime.fromisoformat(checkpoint["eta"])
        assert checkpoint["wind_mph"] == pytest.approx(eta.hour + eta.minute / 60, abs=0.1)


def test_departure_is_local_time_at_the_origin() -> None:
    _, plan = get("plan", depart="2027-01-05T06:00", origin="41.14,-104.82")
    if "error" not in plan:  # This date is in the past or too far ahead on most days.
        assert plan["departure"] == "2027-01-05T13:00:00Z"
    _, plan = get("plan")
    departure = datetime.fromisoformat(plan["departure"])
    assert plan["departure_timezone"] == "America/Chicago"
    assert departure.hour in (11, 12)  # 6:00 in Central time, summer or winter.


def test_rest_switch() -> None:
    assert get("plan")[1]["with_rests"] is False
    assert get("plan", rests="1")[1]["with_rests"] is True


def test_heatmap_covers_48_hours(services: FakeServices) -> None:
    services.weather = windy_north
    status, heat = get("heatmap")
    assert status == 200
    assert heat["hours"] == 48
    assert 0 < len(heat["cells"]) == len(heat["wind_mph"]) <= 220
    assert all(len(cell) == 49 for cell in heat["wind_mph"])
    assert max(heat["cells"]) < heat["rows"] * heat["cols"]
    assert heat["scales"]["wind"]["no_travel"] == 45


@pytest.mark.parametrize(
    ("changes", "field", "text"),
    [
        ({"origin": ""}, "origin", "Choose where the trip starts"),
        ({"destination": "nowhere"}, "destination", "Pick a place"),
        ({"destination": "40.0,-100.0"}, "destination", "same place"),
        ({"origin": "nan,1"}, "origin", "Pick a place"),
        ({"load": "heavy"}, "load", "as a number"),
        ({"load": "-1"}, "load", "negative"),
        ({"load": "nan"}, "load", "as a number"),
        ({"depart": "2020-01-01T06:00"}, "depart", "has passed"),
        ({"depart": "soon"}, "depart", "departure time"),
        ({"every": "15"}, "every", ""),
    ],
)
def test_wrong_input(changes: dict[str, str], field: str, text: str) -> None:
    status, answer = get("plan", **changes)
    assert status == 400
    assert answer["error"]["code"] == "invalid_input"
    assert text in answer["error"]["fields"][field]


def test_trip_past_the_forecast() -> None:
    status, answer = get("plan", depart=six_o_clock(17))
    assert (status, answer["error"]["code"]) == (400, "past_forecast")


def test_heatmap_stops_where_the_forecast_stops() -> None:
    status, heat = get("heatmap", depart=six_o_clock(14))
    assert status == 200
    assert 1 <= heat["hours"] < 48


@pytest.mark.parametrize(
    ("down", "path", "service"),
    [
        ({"valhalla": 503, "project-osrm": 503}, "routes", "router"),
        ({"open-meteo": 429, "met.no": 503}, "plan", "eather"),
        ({"open-meteo": 429, "met.no": 503}, "heatmap", "eather"),
    ],
)
def test_service_down(
    services: FakeServices, down: dict[str, int], path: str, service: str
) -> None:
    services.down = down
    status, answer = get(path)
    assert (status, answer["error"]["code"]) == (502, "service_down")
    assert service in answer["error"]["message"]
    assert "routes" not in answer


def test_routes_still_work_without_weather(services: FakeServices) -> None:
    services.down = {"open-meteo": 503, "met.no": 503}
    status, answer = get("routes")
    assert status == 200
    assert len(answer["routes"]) == 3


def test_no_road(services: FakeServices) -> None:
    services.roads = []
    status, answer = get("plan")
    assert (status, answer["error"]["code"]) == (404, "no_route")


def test_places() -> None:
    cheyenne = {
        "label": "Cheyenne, Wyoming",
        "lat": 41.14,
        "lon": -104.8202,
        "timezone": "America/Denver",
    }
    assert Client().get("/api/places", {"q": "cheyenne"}).json() == {"places": [cheyenne]}
    assert Client().get("/api/places", {"q": "qqqqxx"}).json() == {"places": []}
    assert Client().get("/api/places", {"q": "c"}).json() == {"places": []}


def test_answers_may_be_cached_but_errors_may_not() -> None:
    assert "max-age" in Client().get("/api/plan", TRIP)["Cache-Control"]
    assert Client().get("/api/plan")["Cache-Control"] == "no-store"


def test_only_get() -> None:
    assert Client().post("/api/plan", TRIP).status_code == 405


def test_security_headers() -> None:
    response = Client().get("/api/health")
    assert response["X-Content-Type-Options"] == "nosniff"
    assert response["X-Frame-Options"] == "DENY"
    assert "default-src 'self'" in response["Content-Security-Policy"]
