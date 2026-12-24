"""Stand-ins for the free services, in the format the real ones use."""

import json
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from itertools import pairwise
from typing import Any

import httpx

from planner.geo import Point, distance_mi

ORIGIN = (40.0, -100.0)
DESTINATION = (40.0, -96.0)
MPH = 60


def encode(points: list[Point], precision: int) -> str:
    """The reverse of decode_polyline."""
    text = ""
    last = [0, 0]
    for point in points:
        for axis in (0, 1):
            value = round(point[axis] * 10**precision)
            delta = value - last[axis]
            last[axis] = value
            bits = ~(delta << 1) if delta < 0 else delta << 1
            while bits >= 0x20:
                text += chr((0x20 | (bits & 0x1F)) + 63)
                bits >>= 5
            text += chr(bits + 63)
    return text


def line(*corners: Point, steps: int = 40) -> list[Point]:
    points = [corners[0]]
    for a, b in pairwise(corners):
        points += [
            (a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps)
            for i in range(1, steps + 1)
        ]
    return points


DIRECT = line(ORIGIN, DESTINATION)
NORTH = line(ORIGIN, (41.0, -98.0), DESTINATION)
SOUTH = line(ORIGIN, (39.0, -98.0), DESTINATION)


def valhalla_trip(points: list[Point], road: str) -> dict[str, Any]:
    miles = sum(distance_mi(a, b) for a, b in pairwise(points))
    end = len(points) - 1
    drive = {
        "begin_shape_index": 0,
        "end_shape_index": end,
        "length": miles,
        "time": miles / MPH * 3600,
        "street_names": [road],
    }
    arrive = {"begin_shape_index": end, "end_shape_index": end, "length": 0, "time": 0}
    return {"legs": [{"shape": encode(points, 6), "maneuvers": [drive, arrive]}]}


class FakeServices:
    def __init__(self) -> None:
        self.roads = [(DIRECT, "I 80"), (NORTH, "I 90"), (SOUTH, "I 70")]
        self.weather: Callable[[float, float, int], dict[str, float | None]] = (
            lambda lat, lon, time: {}
        )
        self.down: dict[str, int] = {}  # Part of a host name, and the status it answers with.
        self.calls: list[str] = []

    def answer(self, request: httpx.Request) -> httpx.Response:
        host = request.url.host
        self.calls.append(host)
        for part, status in self.down.items():
            if part in host:
                return httpx.Response(status, json={})
        if "valhalla" in host:
            return self._valhalla(json.loads(request.content))
        if host == "api.open-meteo.com":
            return self._open_meteo(request.url.params)
        if "met.no" in host:
            return self._met_norway()
        if "photon" in host:
            return self._photon(request.url.params["q"])
        return httpx.Response(503, json={})

    def _valhalla(self, body: dict[str, Any]) -> httpx.Response:
        if len(body["locations"]) > 2 or not self.roads:
            return httpx.Response(400, json={"error_code": 442, "error": "No path"})
        trips = [{"trip": valhalla_trip(points, road)} for points, road in self.roads]
        return httpx.Response(200, json=trips[0] | {"alternates": trips[1:]})

    def _open_meteo(self, params: httpx.QueryParams) -> httpx.Response:
        start = datetime.fromisoformat(params["start_date"]).replace(tzinfo=UTC)
        end = datetime.fromisoformat(params["end_date"]).replace(tzinfo=UTC) + timedelta(days=1)
        times = list(range(int(start.timestamp()), int(end.timestamp()), 3600))
        lats, lons = params["latitude"].split(","), params["longitude"].split(",")
        places = []
        for lat, lon in zip(lats, lons, strict=True):
            hours = [self.weather(float(lat), float(lon), time) for time in times]
            hourly = {
                name: [hour.get(name, 0.0) for hour in hours]
                for name in params["hourly"].split(",")
            }
            places.append({"hourly": {"time": times} | hourly})
        return httpx.Response(200, json=places if len(places) > 1 else places[0])

    def _met_norway(self) -> httpx.Response:
        """10 m/s of wind and 2.54 mm of water an hour, falling as snow."""
        now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        data = {
            "instant": {"details": {"wind_speed": 10.0}},
            "next_1_hours": {
                "summary": {"symbol_code": "snow"},
                "details": {"precipitation_amount": 2.54},
            },
        }
        series = [
            {"time": (now + timedelta(hours=hour)).isoformat(), "data": data} for hour in range(60)
        ]
        return httpx.Response(200, json={"properties": {"timeseries": series}})

    def _photon(self, query: str) -> httpx.Response:
        feature = {
            "geometry": {"coordinates": [-104.8202, 41.14]},
            "properties": {
                "name": "Cheyenne",
                "state": "Wyoming",
                "country": "United States",
                "countrycode": "US",
                "type": "city",
            },
        }
        found = [feature, feature] if query.lower() in "cheyenne" else []
        return httpx.Response(200, json={"features": found})
