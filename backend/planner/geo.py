"""Small geometry helpers. Points are (lat, lon) in degrees, distances are miles."""

from bisect import bisect_left
from collections.abc import Sequence
from itertools import pairwise
from math import asin, ceil, cos, floor, hypot, radians, sin, sqrt

EARTH_RADIUS_MI = 3958.8
MILES_PER_DEGREE = 69.0

Point = tuple[float, float]


def distance_mi(a: Point, b: Point) -> float:
    """Great-circle distance."""
    lat1, lon1, lat2, lon2 = map(radians, (*a, *b))
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_MI * asin(sqrt(h))


def cumulative_mi(points: Sequence[Point]) -> list[float]:
    total = 0.0
    miles = [0.0]
    for a, b in pairwise(points):
        total += distance_mi(a, b)
        miles.append(total)
    return miles


def interpolate(xs: Sequence[float], ys: Sequence[float], x: float) -> float:
    """Piecewise-linear y at x. Outside the range the end value is used."""
    i = bisect_left(xs, x)
    if i == 0:
        return ys[0]
    if i == len(xs):
        return ys[-1]
    x0, x1 = xs[i - 1], xs[i]
    return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - x0) / (x1 - x0)


def decode_polyline(encoded: str, precision: int) -> list[Point]:
    """Decode Google's polyline format. OSRM uses precision 5, Valhalla 6."""
    points: list[Point] = []
    index = lat = lon = 0
    while index < len(encoded):
        deltas = []
        for _ in range(2):
            shift = result = 0
            while True:
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat += deltas[0]
        lon += deltas[1]
        points.append((lat / 10**precision, lon / 10**precision))
    return points


class Proximity:
    """Answers "is this point within `radius_mi` of the line?" using a grid of cells."""

    def __init__(self, line: Sequence[Point], radius_mi: float) -> None:
        self._radius = radius_mi
        self._cell = radius_mi / MILES_PER_DEGREE
        self._cells: dict[tuple[int, int], list[Point]] = {}
        for point in densify(line, radius_mi):
            self._cells.setdefault(self._key(point), []).append(point)

    def _key(self, point: Point) -> tuple[int, int]:
        return floor(point[0] / self._cell), floor(point[1] / self._cell)

    def near(self, point: Point) -> bool:
        row, col = self._key(point)
        # A degree of longitude is shorter away from the equator, so look further sideways.
        side = ceil(1 / max(cos(radians(point[0])), 0.1))
        return any(
            distance_mi(point, other) <= self._radius
            for r in range(row - 1, row + 2)
            for c in range(col - side, col + side + 1)
            for other in self._cells.get((r, c), ())
        )


def densify(line: Sequence[Point], step_mi: float) -> list[Point]:
    """Points along the line, one every `step_mi`, plus the last one."""
    miles = cumulative_mi(line)
    lats = [p[0] for p in line]
    lons = [p[1] for p in line]
    count = int(miles[-1] // step_mi)
    marks = [i * step_mi for i in range(count + 1)] + [miles[-1]]
    return [(interpolate(miles, lats, m), interpolate(miles, lons, m)) for m in marks]


def simplify(points: Sequence[Point], tolerance_mi: float) -> list[int]:
    """Indexes of the points to keep so the line moves less than the tolerance (Douglas-Peucker)."""
    x = [lon * cos(radians(points[0][0])) * MILES_PER_DEGREE for _, lon in points]
    y = [lat * MILES_PER_DEGREE for lat, _ in points]
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        dx, dy = x[last] - x[first], y[last] - y[first]
        length = hypot(dx, dy)
        worst, index = tolerance_mi, 0
        for i in range(first + 1, last):
            px, py = x[i] - x[first], y[i] - y[first]
            off = abs(px * dy - py * dx) / length if length else hypot(px, py)
            if off > worst:
                worst, index = off, i
        if index:
            keep.add(index)
            stack += [(first, index), (index, last)]
    return sorted(keep)
