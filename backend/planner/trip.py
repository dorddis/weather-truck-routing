"""Where the truck is, and when: checkpoints and arrival times along one route."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from itertools import pairwise
from math import ceil

from planner.geo import Point, interpolate
from planner.routing import Route

# US rule for truck drivers (49 CFR 395.3): 11 hours of driving, then 10 hours off duty.
DRIVING_LIMIT_S = 11 * 3600
REST_S = 10 * 3600


@dataclass(frozen=True)
class Stop:
    """A checkpoint. It stands for the miles halfway to its neighbours on both sides."""

    mile: float
    from_mile: float
    to_mile: float
    point: Point
    eta: datetime

    @property
    def miles(self) -> float:
        return self.to_mile - self.from_mile


def rest_s(driven_s: float, with_rests: bool) -> float:
    """Rest taken before reaching this much driving. The 11th hour itself is still allowed."""
    if not with_rests or driven_s <= DRIVING_LIMIT_S:
        return 0.0
    return (ceil(driven_s / DRIVING_LIMIT_S) - 1) * REST_S


def travel_s(route: Route, with_rests: bool) -> float:
    return route.duration_s + rest_s(route.duration_s, with_rests)


def checkpoint_miles(distance_mi: float, every_mi: float) -> list[float]:
    """0, every, 2 x every, ... and always the destination."""
    marks = [i * every_mi for i in range(ceil(distance_mi / every_mi))]
    if len(marks) > 1 and distance_mi - marks[-1] < 1:
        marks.pop()
    return [*marks, distance_mi]


def checkpoints(route: Route, departure: datetime, every_mi: float, with_rests: bool) -> list[Stop]:
    marks = checkpoint_miles(route.distance_mi, every_mi)
    middles = [(a + b) / 2 for a, b in pairwise(marks)]
    stops = []
    for mark, start, end in zip(marks, [0.0, *middles], [*middles, marks[-1]], strict=True):
        driven = interpolate(route.miles, route.seconds, mark)
        eta = departure + timedelta(seconds=driven + rest_s(driven, with_rests))
        stops.append(Stop(mark, start, end, route.point_at(mark), eta))
    return stops


def timeline(
    route: Route, vertices: Sequence[int], with_rests: bool
) -> list[tuple[float, float, float, float]]:
    """(lon, lat, mile, minutes since departure) at the given vertices, for drawing the route.

    A rest stop shows up as two entries at the same mile.
    """
    path = []
    rested = 0.0
    for i in vertices:
        (lat, lon), mile, driven = route.points[i], route.miles[i], route.seconds[i]
        rest = rest_s(driven, with_rests)
        while rested < rest:
            limit_s = (round(rested / REST_S) + 1) * DRIVING_LIMIT_S
            stop_mile = interpolate(route.seconds, route.miles, limit_s)
            stop_lat, stop_lon = route.point_at(stop_mile)
            for off_duty in (rested, rested + REST_S):
                path.append((stop_lon, stop_lat, stop_mile, (limit_s + off_duty) / 60))
            rested += REST_S
        path.append((lon, lat, mile, (driven + rest) / 60))
    return path
