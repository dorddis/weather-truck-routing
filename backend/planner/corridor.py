"""The weather along the trip corridor for the 48 hours after departure."""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from math import ceil, floor

from planner.geo import MILES_PER_DEGREE, Point, Proximity
from planner.routing import Route
from planner.weather import ForecastRangeError, forecasts

HOURS = 48
CORRIDOR_MI = 30
MAX_CELLS = 220
STEPS_DEG = (0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.25, 1.5, 2.0)


@dataclass(frozen=True)
class Grid:
    """Grid points near a route. Row 0 is the southern edge, column 0 the western one."""

    south: float
    west: float
    step: float
    rows: int
    cols: int
    cells: list[tuple[int, int]]

    def point(self, cell: tuple[int, int]) -> Point:
        return round(self.south + cell[0] * self.step, 4), round(self.west + cell[1] * self.step, 4)


@dataclass(frozen=True)
class Heatmap:
    grid: Grid
    source: str
    hours: int  # The last hour with a forecast, normally 48.
    wind_mph: list[list[int]]  # One list per cell, one value per hour.
    rain_in_x100: list[list[int]]
    snow_in_x10: list[list[int]]


def corridor_grid(routes: Sequence[Route]) -> Grid:
    """The finest grid that covers the corridor with at most MAX_CELLS points."""
    grid = _grid(routes, STEPS_DEG[-1])
    for step in reversed(STEPS_DEG[:-1]):
        finer = _grid(routes, step)
        if len(finer.cells) > MAX_CELLS:
            break
        grid = finer
    return grid


def _grid(routes: Sequence[Route], step: float) -> Grid:
    # One step more than the corridor, so its edge lies between two known points.
    reach = CORRIDOR_MI + 0.75 * step * MILES_PER_DEGREE
    lats = [p[0] for route in routes for p in route.points]
    lons = [p[1] for route in routes for p in route.points]
    margin = reach / MILES_PER_DEGREE
    south, west = floor((min(lats) - margin) / step), floor((min(lons) - 1.5 * margin) / step)
    rows = ceil((max(lats) + margin) / step) - south + 1
    cols = ceil((max(lons) + 1.5 * margin) / step) - west + 1
    grid = Grid(round(south * step, 4), round(west * step, 4), step, rows, cols, [])
    lines = [Proximity(route.points, reach) for route in routes]
    grid.cells.extend(
        cell
        for cell in ((r, c) for r in range(rows) for c in range(cols))
        if any(line.near(grid.point(cell)) for line in lines)
    )
    return grid


def build_heatmap(routes: Sequence[Route], departure: datetime) -> Heatmap:
    grid = corridor_grid(routes)
    places = [grid.point(cell) for cell in grid.cells]
    hours = HOURS
    try:
        found = forecasts(places, departure, departure + timedelta(hours=hours))
    except ForecastRangeError as error:
        hours = int((error.last_hour - departure).total_seconds() // 3600) - 1
        if hours < 1:
            raise
        found = forecasts(places, departure, departure + timedelta(hours=hours))
    moments = [departure + timedelta(hours=h) for h in range(hours + 1)]
    weather = [[forecast.at(moment) for moment in moments] for forecast in found.forecasts]
    return Heatmap(
        grid=grid,
        source=found.source,
        hours=hours,
        wind_mph=[[round(w.wind_mph) for w in cell] for cell in weather],
        rain_in_x100=[[round(w.rain_in * 100) for w in cell] for cell in weather],
        snow_in_x10=[[round(w.snow_in * 10) for w in cell] for cell in weather],
    )
