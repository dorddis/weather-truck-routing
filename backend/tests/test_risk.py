"""The brief's table and load rules, at every edge and just around it."""

import pytest

from planner.risk import Level, assess

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = Level

WIND = [
    (0, LOW),
    (24.9, LOW),
    (25, MODERATE),
    (34, MODERATE),
    (34.9, MODERATE),
    (35, HIGH),
    (44, HIGH),
    (44.9, HIGH),
    (45, SEVERE),
    (54, SEVERE),
    (54.9, SEVERE),
    (55, NO_TRAVEL),
    (80, NO_TRAVEL),
]
RAIN = [
    (0, LOW),
    (0.099, LOW),
    (0.10, MODERATE),
    (0.249, MODERATE),
    (0.25, HIGH),
    (0.499, HIGH),
    (0.50, SEVERE),
    (1.00, SEVERE),
    (1.001, NO_TRAVEL),
]
SNOW = [
    (0, LOW),
    (0.499, LOW),
    (0.5, MODERATE),
    (0.999, MODERATE),
    (1.0, HIGH),
    (1.999, HIGH),
    (2.0, SEVERE),
    (3.0, SEVERE),
    (3.001, NO_TRAVEL),
]


@pytest.mark.parametrize(("mph", "level"), WIND)
def test_wind(mph: float, level: Level) -> None:
    assert assess(mph, 0, 0, load_lb=10_000).wind == level


@pytest.mark.parametrize(("inches", "level"), RAIN)
def test_rain(inches: float, level: Level) -> None:
    assert assess(0, inches, 0, load_lb=10_000).rain == level


@pytest.mark.parametrize(("inches", "level"), SNOW)
def test_snow(inches: float, level: Level) -> None:
    assert assess(0, 0, inches, load_lb=10_000).snow == level


@pytest.mark.parametrize("load_lb", [0, 30_000, 30_001, 40_001, 80_000])
def test_no_travel_from_55_mph_with_any_load(load_lb: float) -> None:
    assert assess(55, 0, 0, load_lb).level == NO_TRAVEL


@pytest.mark.parametrize(
    ("mph", "load_lb", "level"),
    [
        (45, 30_000, SEVERE),
        (45, 30_001, NO_TRAVEL),
        (54.9, 30_001, NO_TRAVEL),
        (44.9, 30_001, HIGH),
        (45, 40_001, NO_TRAVEL),
        (35, 40_000, HIGH),
        (35, 40_001, SEVERE),
        (44.9, 40_001, SEVERE),
        (34.9, 40_001, MODERATE),
        (24.9, 40_001, LOW),
    ],
)
def test_heavy_loads(mph: float, load_lb: float, level: Level) -> None:
    assert assess(mph, 0, 0, load_lb).level == level


def test_load_does_not_change_rain_or_snow() -> None:
    assert assess(0, 0.3, 1.5, 10_000) == assess(0, 0.3, 1.5, 80_000)


@pytest.mark.parametrize(
    ("wind", "rain", "snow", "level"),
    [(50, 0, 0, SEVERE), (0, 0.3, 0, HIGH), (0, 0, 4, NO_TRAVEL), (30, 0.6, 1.2, SEVERE)],
)
def test_worst_of_the_three_counts(wind: float, rain: float, snow: float, level: Level) -> None:
    assert assess(wind, rain, snow, load_lb=10_000).level == level
