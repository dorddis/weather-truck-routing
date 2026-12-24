"""Up to three different truck routes between two places.

1. Valhalla's truck profile gives the fastest route and its alternatives.
2. If that leaves fewer than three, the truck is sent through an interstate junction city.
3. Every candidate passes the same check: not much slower, really different, no doubling back.

If Valhalla fails or the trip is too long for it, OSRM's car profile is used and labelled.
"""

import re
import threading
from collections import defaultdict
from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass, replace
from itertools import chain, pairwise, starmap
from typing import Any

from django.core.cache import caches

from planner.geo import (
    Point,
    Proximity,
    cumulative_mi,
    decode_polyline,
    densify,
    distance_mi,
    interpolate,
)
from planner.http import RateLimiter, ServiceError, fetch_json
from planner.hubs import HUBS

VALHALLA_URL = "https://valhalla1.openstreetmap.de/route"
OSRM_URL = "https://router.project-osrm.org/route/v1/driving/"

WANTED_ROUTES = 3
MAX_VIA_REQUESTS = 4
VALHALLA_MAX_STRAIGHT_MI = 930  # The public server refuses more than 1,500 km.
METERS_PER_MILE = 1609.344

MAX_SLOWDOWN = 1.5  # Compared with the fastest route. With I-80 closed, I-70 is 1.45 times as long.
MAX_SHARED = 0.80  # Part of a route that may run along an accepted one.
SHARED_WITHIN_MI = 1.0
MAX_BACKTRACK_MI = 2.0

# A standard US five-axle truck at the legal limit: 13'6" high, 8'6" wide, 72' long, 80,000 lb.
TRUCK = {"height": 4.11, "width": 2.6, "length": 22.0, "weight": 36.29, "axle_load": 9.07}

ROUTES_TTL_S = 24 * 3600
DEGRADED_TTL_S = 120  # Try again soon when a router did not answer.

# How the two routers say that no road connects the places, or that no road is near one of them.
NO_ROAD = re.compile(r'"error_code": ?(170|171|442)|"code": ?"(NoRoute|NoSegment)"')
MAX_WALK_TO_ROAD_M = 8000

# The servers' usage policy allows one request per second.
_limiter = RateLimiter(1.0)
_lock = threading.Lock()


class NoRouteError(Exception):
    """The router works, but no road connects the two places."""


@dataclass(frozen=True)
class Route:
    points: list[Point]
    miles: list[float]  # Distance from the start at each point.
    seconds: list[float]  # Driving time from the start at each point.
    roads: str
    via: str | None = None

    @property
    def distance_mi(self) -> float:
        return self.miles[-1]

    @property
    def duration_s(self) -> float:
        return self.seconds[-1]

    def point_at(self, mile: float) -> Point:
        return (
            interpolate(self.miles, [p[0] for p in self.points], mile),
            interpolate(self.miles, [p[1] for p in self.points], mile),
        )


@dataclass(frozen=True)
class RouteSet:
    routes: list[Route]
    profile: str  # "truck" or "car"
    note: str | None  # Why there are fewer than three, or why this is not a truck profile.
    degraded: bool = False  # A router did not answer, so another try may give a better result.


@dataclass(frozen=True)
class Step:
    """One instruction of the router: a stretch with its own length and time."""

    points: list[Point]
    miles: float
    seconds: float
    roads: list[str]


# Takes the places to pass and the name of the city in the middle, if there is one.
Router = Callable[[Sequence[Point], str | None], list[Route]]


def find_routes(origin: Point, destination: Point) -> RouteSet:
    """Cached, and the lock makes parallel requests for one trip share one lookup."""
    cache = caches["routes"]
    key = "{:.4f},{:.4f}:{:.4f},{:.4f}".format(*origin, *destination)
    found: RouteSet | None = cache.get(key)
    if found is not None:
        return found
    with _lock:
        found = cache.get(key)
        if found is None:
            found = _find_routes(origin, destination)
            cache.set(key, found, DEGRADED_TTL_S if found.degraded else ROUTES_TTL_S)
        return found


def _find_routes(origin: Point, destination: Point) -> RouteSet:
    if distance_mi(origin, destination) > VALHALLA_MAX_STRAIGHT_MI:
        note = "This trip is too long for the free truck router, so a car profile is used."
        return _collect(_osrm, origin, destination, "car", note)
    try:
        return _collect(_valhalla, origin, destination, "truck")
    except ServiceError:
        note = "The truck router is not answering, so a car profile is used."
        return replace(_collect(_osrm, origin, destination, "car", note), degraded=True)


def _collect(
    router: Router, origin: Point, destination: Point, profile: str, note: str = ""
) -> RouteSet:
    accepted: list[Route] = []
    for candidate in sorted(router([origin, destination], None), key=lambda r: r.duration_s):
        if len(accepted) < WANTED_ROUTES and is_acceptable(candidate, accepted):
            accepted.append(candidate)

    failed = False
    for name in via_candidates(origin, destination, accepted)[:MAX_VIA_REQUESTS]:
        if len(accepted) >= WANTED_ROUTES:
            break
        try:
            [candidate] = router([origin, HUBS[name], destination], name)
        except (ServiceError, NoRouteError):
            failed = True
            break  # Trying the next city would make the result depend on the router's mood.
        if is_acceptable(candidate, accepted):
            accepted.append(candidate)

    if len(accepted) < WANTED_ROUTES:
        reason = (
            "The router did not answer when asked for another one."
            if failed
            else "Any other road is mostly the same, doubles back or takes over 50% longer."
        )
        count = "1 sensible route" if len(accepted) == 1 else f"{len(accepted)} sensible routes"
        note = f"{note} Only {count} found. {reason}".strip()
    accepted.sort(key=lambda r: r.duration_s)
    return RouteSet(accepted, profile, note or None, degraded=failed)


def is_acceptable(candidate: Route, accepted: Sequence[Route]) -> bool:
    """A driver would take this road, and it is a real alternative to the accepted ones."""
    if backtrack_mi(candidate) > MAX_BACKTRACK_MI:
        return False
    return all(
        candidate.duration_s <= MAX_SLOWDOWN * other.duration_s
        and shared_part(candidate, other) <= MAX_SHARED
        for other in accepted
    )


def shared_part(route: Route, other: Route) -> float:
    """Part (0 to 1) of `route` that runs along `other`."""
    nearby = Proximity(other.points, SHARED_WITHIN_MI)
    samples = densify(route.points, 1.0)
    return sum(nearby.near(p) for p in samples) / len(samples)


def backtrack_mi(route: Route) -> float:
    """Miles that pass a place the route has already been at."""
    step = 0.5
    gap = int(3 / step)  # Bends and ramps closer than 3 miles apart are not doubling back.
    samples = densify(route.points, step)
    seen: dict[tuple[int, int], list[int]] = {}
    repeated = 0
    for i, (lat, lon) in enumerate(samples):
        cell = (int(lat * 100), int(lon * 100))
        around = [
            j
            for r in range(cell[0] - 1, cell[0] + 2)
            for c in range(cell[1] - 1, cell[1] + 2)
            for j in seen.get((r, c), ())
        ]
        if any(i - j > gap and distance_mi(samples[j], (lat, lon)) < step / 2 for j in around):
            repeated += 1
        seen.setdefault(cell, []).append(i)
    return repeated * step


def via_candidates(origin: Point, destination: Point, accepted: Sequence[Route]) -> list[str]:
    """Junction cities away from the accepted routes, smallest straight-line detour first."""
    direct = distance_mi(origin, destination)
    clearance = max(12.0, 0.04 * direct)
    known = [Proximity(route.points, clearance) for route in accepted]
    ranked = []
    for name, hub in HUBS.items():
        before, after = distance_mi(origin, hub), distance_mi(hub, destination)
        detour = (before + after) / direct
        if min(before, after) < 0.15 * direct or detour > MAX_SLOWDOWN - 0.1:
            continue
        if not any(route.near(hub) for route in known):
            ranked.append((detour, name))
    return [name for _, name in sorted(ranked)]


def _ask(service: str, url: str, **query: dict[str, Any]) -> Any:
    _limiter.wait()
    try:
        return fetch_json(service, url, timeout=15, **query)
    except ServiceError as error:
        if NO_ROAD.search(error.answer):
            raise NoRouteError from error
        raise


def _valhalla(places: Sequence[Point], via: str | None) -> list[Route]:
    if via and sum(starmap(distance_mi, pairwise(places))) > VALHALLA_MAX_STRAIGHT_MI:
        halves = [_valhalla_trips(pair, via) for pair in pairwise(places)]
        return [_build(chain.from_iterable(_valhalla_steps(half[0]) for half in halves), via)]
    return [_build(_valhalla_steps(trip), via) for trip in _valhalla_trips(places, via)]


def _valhalla_trips(places: Sequence[Point], via: str | None) -> list[dict[str, Any]]:
    locations: list[dict[str, Any]] = [{"lat": lat, "lon": lon} for lat, lon in places]
    for middle in locations[1:-1]:
        middle["type"] = "through"  # Pass this place without turning round.
    body = {
        "locations": locations,
        "costing": "truck",
        "costing_options": {"truck": TRUCK},
        "alternates": 0 if via else WANTED_ROUTES - 1,
        "units": "miles",
    }
    data = _ask("Truck router (Valhalla)", VALHALLA_URL, body=body)
    return [data["trip"], *(alternate["trip"] for alternate in data.get("alternates", []))]


def _valhalla_steps(trip: dict[str, Any]) -> Iterator[Step]:
    for leg in trip["legs"]:
        shape = decode_polyline(leg["shape"], precision=6)
        for maneuver in leg["maneuvers"]:
            points = shape[maneuver["begin_shape_index"] : maneuver["end_shape_index"] + 1]
            roads = maneuver.get("street_names", [])
            yield Step(points, maneuver["length"], maneuver["time"], roads)


def _osrm(places: Sequence[Point], via: str | None) -> list[Route]:
    path = ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in places)
    params = {
        "alternatives": "false" if via else WANTED_ROUTES - 1,
        "steps": "true",
        "geometries": "polyline",
        "overview": "false",
        "continue_straight": "true",
    }
    data = _ask("Backup router (OSRM)", OSRM_URL + path, params=params)
    if any(place["distance"] > MAX_WALK_TO_ROAD_M for place in data["waypoints"]):
        raise NoRouteError  # OSRM starts at the nearest road, even from the middle of the sea.
    return [_build(_osrm_steps(route), via) for route in data["routes"]]


def _osrm_steps(route: dict[str, Any]) -> Iterator[Step]:
    for leg in route["legs"]:
        for step in leg["steps"]:
            points = decode_polyline(step["geometry"], precision=5)
            roads = step.get("ref", "").split("; ")
            yield Step(points, step["distance"] / METERS_PER_MILE, step["duration"], roads)


def _build(steps: Iterable[Step], via: str | None) -> Route:
    """Join the steps. Inside a step, time and the router's miles grow evenly with distance."""
    points: list[Point] = []
    miles: list[float] = []
    seconds: list[float] = []
    road_miles: defaultdict[str, float] = defaultdict(float)
    mile = second = 0.0
    for step in steps:
        along = cumulative_mi(step.points)
        for point, distance in zip(step.points, along, strict=True):
            part = distance / along[-1] if along[-1] else 1.0
            points.append(point)
            miles.append(mile + part * step.miles)
            seconds.append(second + part * step.seconds)
        mile += step.miles
        second += step.seconds
        for road in {highway_number(name) for name in step.roads}:
            if road:
                road_miles[road] += step.miles
    longest = sorted(road_miles.items(), key=lambda item: -item[1])[:3]
    main = [road for road, length in longest if length > 0.1 * mile]
    return Route(points, miles, seconds, ", ".join(main) or "local roads", via)


def highway_number(name: str) -> str | None:
    """ "I 80 West" becomes "I-80", "US 6; US 34" becomes "US-6", street names become None."""
    match = re.match(r"(I|US|[A-Z]{2}) (\d+)", name)
    return f"{match[1]}-{match[2]}" if match else None
