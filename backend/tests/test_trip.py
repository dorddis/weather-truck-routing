from datetime import UTC, datetime, timedelta
from itertools import pairwise

import pytest

from planner.geo import cumulative_mi
from planner.routing import Route
from planner.trip import checkpoint_miles, checkpoints, rest_s, timeline, travel_s

HOUR = 3600
START = datetime(2027, 1, 5, 12, tzinfo=UTC)


def route(hours: float) -> Route:
    points = [(40.0, -100.0), (40.0, -98.0), (40.0, -96.0)]
    return Route(points, cumulative_mi(points), [0.0, hours * HOUR / 2, hours * HOUR], "I-80")


@pytest.mark.parametrize(
    ("distance", "every", "marks"),
    [
        (100, 25, [0, 25, 50, 75, 100]),
        (110, 50, [0, 50, 100, 110]),
        (100.4, 50, [0, 50, 100.4]),
        (12, 25, [0, 12]),
        (0.5, 10, [0, 0.5]),
    ],
)
def test_checkpoint_miles(distance: float, every: float, marks: list[float]) -> None:
    assert checkpoint_miles(distance, every) == marks


@pytest.mark.parametrize("every", [10, 25, 50])
def test_checkpoints_cover_every_mile_once(every: int) -> None:
    stops = checkpoints(route(4), START, every, with_rests=False)
    assert stops[0].from_mile == 0
    assert all(a.to_mile == b.from_mile for a, b in pairwise(stops))
    assert sum(stop.miles for stop in stops) == pytest.approx(route(4).distance_mi)
    assert max(b.mile - a.mile for a, b in pairwise(stops)) <= every + 1


def test_arrival_time_follows_the_driving_time() -> None:
    stops = checkpoints(route(4), START, 50, with_rests=False)
    assert stops[0].eta == START
    assert stops[-1].eta == START + timedelta(hours=4)
    share = stops[1].mile / stops[-1].mile
    assert (stops[1].eta - START).total_seconds() == pytest.approx(4 * HOUR * share, abs=1)


@pytest.mark.parametrize(
    ("driven_h", "rest_h"), [(10.9, 0), (11, 0), (11.01, 10), (22, 10), (22.1, 20), (33.5, 30)]
)
def test_rest_after_every_11_hours(driven_h: float, rest_h: float) -> None:
    assert rest_s(driven_h * HOUR, with_rests=True) == rest_h * HOUR
    assert rest_s(driven_h * HOUR, with_rests=False) == 0


def test_rest_moves_the_later_checkpoints() -> None:
    long = route(20)
    plain = checkpoints(long, START, 25, with_rests=False)
    rested = checkpoints(long, START, 25, with_rests=True)
    delays = {b.eta - a.eta for a, b in zip(plain, rested, strict=True)}
    assert delays == {timedelta(0), timedelta(hours=10)}
    assert travel_s(long, with_rests=True) == 30 * HOUR


def test_timeline_shows_a_rest_as_two_entries_at_one_place() -> None:
    path = timeline(route(20), [0, 1, 2], with_rests=True)
    assert [entry[3] for entry in path] == [0, 600, 660, 1260, 1800]
    assert path[2][:3] == path[3][:3]
