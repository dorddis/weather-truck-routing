"""Puts routes, arrival times, weather, risk and ranking together into the API's answers."""

from collections.abc import Sequence
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from planner import corridor, ranking, risk
from planner.geo import Point, simplify
from planner.places import zone_at
from planner.risk import Level
from planner.routing import Route, RouteSet, find_routes
from planner.trip import checkpoints, rest_s, timeline, travel_s
from planner.weather import forecasts

ROUTE_IDS = "ABC"
Json = dict[str, Any]


@dataclass(frozen=True)
class Trip:
    origin: Point
    destination: Point
    departure: datetime  # With the time zone of the origin.
    load_lb: float
    every_mi: int
    with_rests: bool


def routes_answer(origin: Point, destination: Point) -> Json:
    found = find_routes(origin, destination)
    return _header(found) | {"routes": [_route(r, i) for i, r in enumerate(found.routes)]}


def plan_answer(trip: Trip) -> Json:
    found = find_routes(trip.origin, trip.destination)
    departure = trip.departure.astimezone(UTC)
    stops = [checkpoints(r, departure, trip.every_mi, trip.with_rests) for r in found.routes]
    arrival = departure + timedelta(seconds=max(travel_s(r, trip.with_rests) for r in found.routes))
    places = [stop.point for route_stops in stops for stop in route_stops]
    weather = forecasts(places, departure, arrival)
    upcoming = iter(weather.forecasts)

    routes, scores = [], []
    for index, (route, route_stops) in enumerate(zip(found.routes, stops, strict=True)):
        points: list[Json] = []
        stretches: list[tuple[Level, float]] = []
        for stop in route_stops:
            here = next(upcoming).at(stop.eta)
            level = risk.assess(here.wind_mph, here.rain_in, here.snow_in, trip.load_lb)
            stretches.append((level.level, stop.miles))
            points.append(
                {
                    "mile": round(stop.mile, 1),
                    "from_mile": round(stop.from_mile, 2),
                    "to_mile": round(stop.to_mile, 2),
                    "lat": round(stop.point[0], 5),
                    "lon": round(stop.point[1], 5),
                    "eta": _iso(stop.eta),
                    "timezone": zone_at(stop.point).key,
                    "wind_mph": here.wind_mph,
                    "gust_mph": here.gust_mph,
                    "rain_in": here.rain_in,
                    "snow_in": here.snow_in,
                    "level": level.level,
                    "wind_level": level.wind,
                    "rain_level": level.rain,
                    "snow_level": level.snow,
                }
            )
        result = ranking.score(stretches, travel_s(route, trip.with_rests))
        scores.append(result)
        routes.append(
            _route(route, index, trip.with_rests)
            | {
                "arrival": points[-1]["eta"],
                "worst_level": max(level for level, _ in stretches),
                "average_risk": result.average_risk,
                "miles_by_level": [result.miles_by_level[level] for level in Level],
                "checkpoints": points,
            }
        )
    return _header(found) | {
        "computed_at": _iso(datetime.now(UTC)),
        "departure": _iso(departure),
        "departure_timezone": zone_at(trip.origin).key,
        "load_lb": trip.load_lb,
        "every_mi": trip.every_mi,
        "with_rests": trip.with_rests,
        "weather_source": weather.source,
        "routes": routes,
        "recommendation": _recommendation(found.routes, scores),
    }


def heatmap_answer(origin: Point, destination: Point, departure: datetime, load_lb: float) -> Json:
    heat = corridor.build_heatmap(find_routes(origin, destination).routes, departure)
    grid = heat.grid
    return {
        "departure": _iso(departure),
        "weather_source": heat.source,
        "hours": heat.hours,
        "corridor_mi": corridor.CORRIDOR_MI,
        "scales": {
            "wind": asdict(risk.wind_scale(load_lb)),
            "rain": asdict(risk.RAIN_IN_PER_HR),
            "snow": asdict(risk.SNOW_IN_PER_HR),
        },
        "south": grid.south,
        "west": grid.west,
        "step": grid.step,
        "rows": grid.rows,
        "cols": grid.cols,
        "cells": [row * grid.cols + col for row, col in grid.cells],
        "wind_mph": heat.wind_mph,
        "rain_in_x100": heat.rain_in_x100,
        "snow_in_x10": heat.snow_in_x10,
    }


def _header(found: RouteSet) -> Json:
    return {"profile": found.profile, "note": found.note}


def _route(route: Route, index: int, with_rests: bool = False) -> Json:
    vertices = simplify(route.points, tolerance_mi=route.distance_mi / 20_000)
    return {
        "id": ROUTE_IDS[index],
        "roads": route.roads,
        "via": route.via,
        "distance_mi": round(route.distance_mi, 1),
        "duration_min": round(travel_s(route, with_rests) / 60),
        "rest_min": round(rest_s(route.duration_s, with_rests) / 60),
        "path": [
            [round(lon, 5), round(lat, 5), round(mile, 2), round(minutes, 1)]
            for lon, lat, mile, minutes in timeline(route, vertices, with_rests)
        ],
    }


def _recommendation(routes: Sequence[Route], scores: Sequence[ranking.RouteScore]) -> Json:
    result = ranking.rank(scores)
    best = result.order[0]
    fastest = min(range(len(scores)), key=lambda i: (scores[i].duration_min, i))
    return {
        "order": [ROUTE_IDS[i] for i in result.order],
        "can_travel": scores[best].can_travel,
        "decided_by": None if result.decided_by is None else ranking.CRITERIA[result.decided_by],
        "fastest": ROUTE_IDS[fastest],
        "extra_min": scores[best].duration_min - scores[fastest].duration_min,
        "extra_mi": round(routes[best].distance_mi - routes[fastest].distance_mi, 1),
    }


def _iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")
